import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { ArrowDown } from "@medusajs/icons"
import { Button, Container, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useLocation } from "react-router-dom"

import { downloadAdminCsv } from "../lib/download"

type AccountFilter = "all" | "registered" | "guest"

/**
 * Medusa 2.15.5's Customers list has no native Export action. This widget adds a 1-click
 * Excel-ready CSV export right above the Customers table.
 */
const CustomerExportWidget = () => {
  const [account, setAccount] = useState<AccountFilter>("all")
  const [downloading, setDownloading] = useState(false)
  const location = useLocation()

  const searchQuery = new URLSearchParams(location.search).get("q")?.trim() || ""

  const handleExport = async (onlyMatchingSearch: boolean) => {
    setDownloading(true)
    try {
      const params = new URLSearchParams()
      if (account !== "all") params.set("account", account)
      if (onlyMatchingSearch && searchQuery) params.set("q", searchQuery)
      const qs = params.toString()
      const today = new Date().toISOString().slice(0, 10)

      await downloadAdminCsv(
        `/exports/customers${qs ? `?${qs}` : ""}`,
        `customers-${today}.csv`
      )
      toast.success("Customers CSV downloaded")
    } catch (err: any) {
      toast.error(err?.message || "Failed to export customers")
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Container className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-6 py-4">
      <div className="flex flex-col gap-y-0.5">
        <Text size="small" weight="plus" className="text-ui-fg-base">
          Export Customers
        </Text>
        <Text size="xsmall" className="text-ui-fg-subtle">
          Download customers with phone numbers, addresses, order counts, and total spend (CSV).
        </Text>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={account} onValueChange={(v) => setAccount(v as AccountFilter)}>
          <Select.Trigger className="w-[165px]">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="all">All Customers</Select.Item>
            <Select.Item value="registered">Registered Only</Select.Item>
            <Select.Item value="guest">Guest Customers</Select.Item>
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
          {searchQuery ? "Export All CSV" : "Export Customers CSV"}
        </Button>
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "customer.list.before",
})

export default CustomerExportWidget
