import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { buildCsv, type CsvColumn } from "../../../../lib/csv"
import { requireSellableLocation } from "../../../../lib/inventory/stock-location"
import { PRODUCT_COST_MODULE } from "../../../../modules/productCost"

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

type ProductExportRow = {
  product_id: string
  product_title: string
  handle: string
  status: string
  brand: string
  model_number: string
  categories: string
  collection: string
  product_type: string
  tags: string
  sales_channels: string
  variant_id: string
  variant_title: string
  sku: string
  barcode: string
  options_summary: string
  price_bdt: number | ""
  other_prices: string
  unit_cost: number | ""
  stock_on_shelf: number | ""
  reserved_stock: number | ""
  available_stock: number | ""
  manage_inventory: string
  allow_backorder: string
  thumbnail: string
  images: string
  subtitle: string
  description: string
  created_at: string
}

const COLUMNS: CsvColumn<ProductExportRow>[] = [
  { header: "Product ID", value: (r) => r.product_id },
  { header: "Product Title", value: (r) => r.product_title },
  { header: "Handle", value: (r) => r.handle },
  { header: "Status", value: (r) => r.status },
  { header: "Brand", value: (r) => r.brand },
  { header: "Model Number", value: (r) => r.model_number },
  { header: "Categories", value: (r) => r.categories },
  { header: "Collection", value: (r) => r.collection },
  { header: "Product Type", value: (r) => r.product_type },
  { header: "Tags", value: (r) => r.tags },
  { header: "Sales Channels", value: (r) => r.sales_channels },
  { header: "Variant ID", value: (r) => r.variant_id },
  { header: "Variant Title", value: (r) => r.variant_title },
  { header: "SKU", value: (r) => r.sku },
  { header: "Barcode", value: (r) => r.barcode },
  { header: "Options", value: (r) => r.options_summary },
  { header: "Price (BDT)", value: (r) => r.price_bdt },
  { header: "Other Prices", value: (r) => r.other_prices },
  { header: "Unit Cost", value: (r) => r.unit_cost },
  { header: "Stock On Shelf", value: (r) => r.stock_on_shelf },
  { header: "Reserved Stock", value: (r) => r.reserved_stock },
  { header: "Available Stock", value: (r) => r.available_stock },
  { header: "Manage Inventory", value: (r) => r.manage_inventory },
  { header: "Allow Backorder", value: (r) => r.allow_backorder },
  { header: "Thumbnail URL", value: (r) => r.thumbnail },
  { header: "Image URLs", value: (r) => r.images },
  { header: "Subtitle", value: (r) => r.subtitle },
  { header: "Description", value: (r) => r.description },
  { header: "Created At", value: (r) => r.created_at },
]

/**
 * GET /admin/exports/products[?q=&status=published|draft|proposed|rejected]
 *
 * Streams a complete UTF-8 CSV of all products and variants — including prices, brand,
 * model number, categories, warehouse stock (on shelf / reserved / available), and unit cost.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { q, status } = (req.query ?? {}) as {
    q?: string
    status?: string
  }

  const PAGE = 200
  const products: any[] = []
  const filters: Record<string, unknown> = {}
  if (status && status !== "all") {
    filters.status = status
  }

  let skip = 0
  for (;;) {
    const { data } = await query.graph({
      entity: "product",
      fields: [
        "id",
        "title",
        "subtitle",
        "description",
        "handle",
        "status",
        "thumbnail",
        "metadata",
        "created_at",
        "images.url",
        "categories.name",
        "collection.title",
        "type.value",
        "tags.value",
        "sales_channels.name",
        "variants.id",
        "variants.title",
        "variants.sku",
        "variants.barcode",
        "variants.manage_inventory",
        "variants.allow_backorder",
        "variants.options.value",
        "variants.options.option.title",
        "variants.prices.amount",
        "variants.prices.currency_code",
        "variants.inventory_items.inventory_item_id",
        "variants.inventory_items.required_quantity",
      ],
      filters,
      pagination: { skip, take: PAGE },
    })
    products.push(...(data ?? []))
    if (!data || data.length < PAGE) break
    skip += data.length
  }

  // Optional custom module: Product → Brand link
  const brandByProductId = new Map<string, string>()
  try {
    let bSkip = 0
    for (;;) {
      const { data } = await query.graph({
        entity: "product",
        fields: ["id", "brand.name"],
        pagination: { skip: bSkip, take: PAGE },
      })
      for (const p of data ?? []) {
        const bName = (p as any)?.brand?.name
        if (p?.id && bName) brandByProductId.set(p.id, String(bName))
      }
      if (!data || data.length < PAGE) break
      bSkip += data.length
    }
  } catch {
    // Brand module or link not active — leave Brand blank
  }

  // Warehouse stock levels at the canonical sellable location
  const stockByInventoryItem = new Map<string, { stocked: number; reserved: number }>()
  try {
    const allItemIds = new Set<string>()
    for (const p of products) {
      for (const v of p.variants ?? []) {
        const itemId = v?.inventory_items?.[0]?.inventory_item_id
        if (itemId) allItemIds.add(itemId)
      }
    }
    if (allItemIds.size > 0) {
      const inventory: any = req.scope.resolve(Modules.INVENTORY)
      const location = await requireSellableLocation(req.scope)
      const ids = [...allItemIds]
      for (let i = 0; i < ids.length; i += 500) {
        const levels = await inventory.listInventoryLevels({
          inventory_item_id: ids.slice(i, i + 500),
          location_id: location.id,
        })
        for (const lvl of levels ?? []) {
          stockByInventoryItem.set(lvl.inventory_item_id, {
            stocked: num(lvl.stocked_quantity),
            reserved: num(lvl.reserved_quantity),
          })
        }
      }
    }
  } catch {
    // No sellable location configured yet — stock columns stay blank
  }

  // Unit costs (VariantCost for basic mode, falling back to latest StockBatch landed cost)
  const costByVariant = new Map<string, number>()
  try {
    const costSvc: any = req.scope.resolve(PRODUCT_COST_MODULE)
    const [variantCosts, batches] = await Promise.all([
      costSvc.listVariantCosts({}, { take: 200000 }).catch(() => []),
      costSvc.listStockBatches({}, { take: 200000 }).catch(() => []),
    ])
    for (const vc of variantCosts ?? []) {
      const c = num(vc.cost)
      if (vc.variant_id && c > 0) costByVariant.set(vc.variant_id, c)
    }
    const latestBatchByVariant = new Map<string, { ts: number; cost: number }>()
    for (const b of batches ?? []) {
      if (!b?.variant_id) continue
      const ts = new Date(b.received_date ?? b.created_at ?? 0).getTime() || 0
      const cur = latestBatchByVariant.get(b.variant_id)
      if (!cur || ts >= cur.ts) {
        latestBatchByVariant.set(b.variant_id, { ts, cost: num(b.landed_unit_cost) })
      }
    }
    for (const [vid, info] of latestBatchByVariant) {
      if (!costByVariant.has(vid) && info.cost > 0) {
        costByVariant.set(vid, info.cost)
      }
    }
  } catch {
    // Product cost module unavailable
  }

  products.sort(
    (a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
  )

  const search = (q ?? "").trim().toLowerCase()
  const rows: ProductExportRow[] = []

  for (const p of products) {
    const brand = brandByProductId.get(p.id) ?? ""
    const modelNumber = String((p.metadata as any)?.model_number ?? "").trim()
    const categories = ((p.categories ?? []) as any[])
      .map((c) => c?.name)
      .filter(Boolean)
      .join("; ")
    const collection = String(p.collection?.title ?? "").trim()
    const productType = String(p.type?.value ?? "").trim()
    const tags = ((p.tags ?? []) as any[])
      .map((t) => t?.value)
      .filter(Boolean)
      .join("; ")
    const salesChannels = ((p.sales_channels ?? []) as any[])
      .map((sc) => sc?.name)
      .filter(Boolean)
      .join("; ")
    const images = ((p.images ?? []) as any[])
      .map((img) => img?.url)
      .filter(Boolean)
      .join("; ")
    const createdAt = p.created_at ? new Date(p.created_at).toISOString() : ""

    const variants = (p.variants ?? []) as any[]
    const list = variants.length > 0 ? variants : [null]

    for (const v of list) {
      const variantTitle = String(v?.title ?? "").trim()
      const sku = String(v?.sku ?? "").trim()
      const barcode = String(v?.barcode ?? "").trim()

      if (search) {
        const haystack = [
          p.title,
          p.handle,
          brand,
          modelNumber,
          categories,
          collection,
          tags,
          variantTitle,
          sku,
          barcode,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
        if (!haystack.includes(search)) continue
      }

      const optionsSummary = ((v?.options ?? []) as any[])
        .map((o) => {
          const optName = o?.option?.title
          const val = o?.value
          if (!val) return ""
          return optName ? `${optName}: ${val}` : String(val)
        })
        .filter(Boolean)
        .join("; ")

      let priceBdt: number | "" = ""
      const otherPricesList: string[] = []
      for (const pr of (v?.prices ?? []) as any[]) {
        const cur = String(pr?.currency_code ?? "").toLowerCase()
        const amt = num(pr?.amount)
        if (cur === "bdt") {
          priceBdt = amt
        } else if (cur) {
          otherPricesList.push(`${cur.toUpperCase()} ${amt}`)
        }
      }

      const manageInventory = v ? v.manage_inventory !== false : false
      const allowBackorder = v ? Boolean(v.allow_backorder) : false
      const itemLink = v?.inventory_items?.[0]
      const itemId = itemLink?.inventory_item_id
      const requiredQty = Math.max(1, num(itemLink?.required_quantity) || 1)
      const lvl = itemId ? stockByInventoryItem.get(itemId) : undefined

      let stockOnShelf: number | "" = ""
      let reservedStock: number | "" = ""
      let availableStock: number | "" = ""
      if (v && manageInventory && lvl) {
        stockOnShelf = Math.floor(lvl.stocked / requiredQty)
        reservedStock = Math.ceil(lvl.reserved / requiredQty)
        availableStock = Math.max(0, Math.floor((lvl.stocked - lvl.reserved) / requiredQty))
      }

      const unitCost = v?.id && costByVariant.has(v.id)
        ? Math.round((costByVariant.get(v.id) ?? 0) * 100) / 100
        : ""

      rows.push({
        product_id: p.id,
        product_title: String(p.title ?? "").trim(),
        handle: String(p.handle ?? "").trim(),
        status: String(p.status ?? "").trim(),
        brand,
        model_number: modelNumber,
        categories,
        collection,
        product_type: productType,
        tags,
        sales_channels: salesChannels,
        variant_id: v?.id ?? "",
        variant_title: variantTitle,
        sku,
        barcode,
        options_summary: optionsSummary,
        price_bdt: priceBdt,
        other_prices: otherPricesList.join("; "),
        unit_cost: unitCost,
        stock_on_shelf: stockOnShelf,
        reserved_stock: reservedStock,
        available_stock: availableStock,
        manage_inventory: v ? (manageInventory ? "Yes" : "No") : "",
        allow_backorder: v ? (allowBackorder ? "Yes" : "No") : "",
        thumbnail: String(p.thumbnail ?? "").trim(),
        images,
        subtitle: String(p.subtitle ?? "").trim(),
        description: String(p.description ?? "").trim(),
        created_at: createdAt,
      })
    }
  }

  const csv = buildCsv(COLUMNS, rows)
  const dateTag = new Date().toISOString().slice(0, 10)
  const filename = `products-${dateTag}.csv`

  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`)
  res.setHeader("Cache-Control", "no-store")
  res.status(200).send(csv)
}
