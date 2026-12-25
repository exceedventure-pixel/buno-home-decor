import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { ArrowDown } from "@medusajs/icons"
import { Button, Container, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useLocation } from "react-router-dom"

import { downloadAdminCsv } from "../lib/download"

type ProductStatusFilter = "all" | "published" | "draft"

/**
 * Direct 1-click CSV download of all products & variants (including prices, SKUs, brand,
 * model number, warehouse stock, and unit cost) without waiting on background storage jobs.
 */
const ProductExportWidget = () => {
  const [status, setStatus] = useState<ProductStatusFilter>("all")
  const [downloading, setDownloading] = useState(false)
  const location = useLocation()

  const searchQuery = new URLSearchParams(location.search).get("q")?.trim() || ""

  const handleExport = async (onlyMatchingSearch: boolean) => {
    setDownloading(true)
    try {
      const params = new URLSearchParams()
      if (status !== "all") params.set("status", status)
      if (onlyMatchingSearch && searchQuery) params.set("q", searchQuery)
      const qs = params.toString()
      const today = new Date().toISOString().slice(0, 10)

      await downloadAdminCsv(
        `/exports/products${qs ? `?${qs}` : ""}`,
        `products-${today}.csv`
      )
      toast.success("Products CSV downloaded")
    } catch (err: any) {
      toast.error(err?.message || "Failed to export products")
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Container className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-6 py-4">
      <div className="flex flex-col gap-y-0.5">
        <Text size="small" weight="plus" className="text-ui-fg-base">
          Export Products &amp; Stock
        </Text>
        <Text size="xsmall" className="text-ui-fg-subtle">
          Instant CSV download of products, variants, prices, brand, model number, warehouse stock, and unit cost.
        </Text>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={status} onValueChange={(v) => setStatus(v as ProductStatusFilter)}>
          <Select.Trigger className="w-[155px]">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="all">All Statuses</Select.Item>
            <Select.Item value="published">Published Only</Select.Item>
            <Select.Item value="draft">Drafts Only</Select.Item>
          </Select.Content>
        </Select>

        {searchQuery && (
          <Button
            size="small"
            variant="secondary"
            disabled={downloading}
            onClick={() => handleExport(true)}
          >
            <ArrowDown />
            Export Filtered (&ldquo;{searchQuery}&rdquo;)
          </Button>
        )}

        <Button
          size="small"
          variant="secondary"
          isLoading={downloading}
          disabled={downloading}
          onClick={() => handleExport(false)}
        >
          <ArrowDown />
          {searchQuery ? "Export All CSV" : "Export Products CSV"}
        </Button>
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "product.list.before",
})

export default ProductExportWidget
