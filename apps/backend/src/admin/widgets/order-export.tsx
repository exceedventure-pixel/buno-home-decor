import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { ArrowDown } from "@medusajs/icons"
import { Button, Container, Input, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { downloadAdminCsv } from "../lib/download"

const STATUS_OPTIONS: Array<[string, string]> = [
  ["all", "All Statuses"],
  ["backorder", "Backorders"],
  ["new_order", "New Order"],
  ["confirmed", "Confirmed"],
  ["in_production", "In Production"],
  ["ready_to_dispatch", "Ready to Dispatch"],
  ["courier_booked", "Courier Booked"],
  ["on_hold", "On Hold"],
  ["dispatched", "Dispatched"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
  ["returned", "Returned"],
  ["refunded", "Refunded"],
]

const PAYMENT_OPTIONS: Array<[string, string]> = [
  ["all", "All Payments"],
  ["unpaid", "Unpaid"],
  ["cod", "Cash on Delivery"],
  ["advance_paid", "Advance Paid"],
  ["partially_paid", "Partially Paid"],
  ["paid", "Paid"],
  ["partially_refunded", "Partially Refunded"],
  ["refunded", "Refunded"],
]

/**
 * 1-click CSV export of orders (customer, address, items, statuses, payments, courier, P&L)
 * above the Orders table. Uses the same derived statuses as the Order Processing queue.
 */
const OrderExportWidget = () => {
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [status, setStatus] = useState("all")
  const [payment, setPayment] = useState("all")
  const [downloading, setDownloading] = useState(false)

  const handleExport = async () => {
    if (from && to && from > to) {
      toast.error("'From' date must be on or before the 'To' date")
      return
    }
    setDownloading(true)
    try {
      const params = new URLSearchParams()
      if (from) params.set("from", from)
      if (to) params.set("to", to)
      if (status !== "all") params.set("status", status)
      if (payment !== "all") params.set("payment", payment)
      const qs = params.toString()
      const today = new Date().toISOString().slice(0, 10)

      await downloadAdminCsv(`/exports/orders${qs ? `?${qs}` : ""}`, `orders-${today}.csv`)
      toast.success("Orders CSV downloaded")
    } catch (err: any) {
      toast.error(err?.message || "Failed to export orders")
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Container className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-6 py-4">
      <div className="flex flex-col gap-y-0.5">
        <Text size="small" weight="plus" className="text-ui-fg-base">
          Export Orders
        </Text>
        <Text size="xsmall" className="text-ui-fg-subtle">
          Download orders with customer details, items, payment, courier and profit (CSV).
        </Text>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Text size="xsmall" className="text-ui-fg-subtle">
            From
          </Text>
          <Input
            type="date"
            size="small"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className="w-[140px]"
          />
        </div>
        <div className="flex items-center gap-1">
          <Text size="xsmall" className="text-ui-fg-subtle">
            To
          </Text>
          <Input
            type="date"
            size="small"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="w-[140px]"
          />
        </div>

        <Select size="small" value={status} onValueChange={setStatus}>
          <Select.Trigger className="w-[160px]">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            {STATUS_OPTIONS.map(([value, text]) => (
              <Select.Item key={value} value={value}>
                {text}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>

        <Select size="small" value={payment} onValueChange={setPayment}>
          <Select.Trigger className="w-[165px]">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            {PAYMENT_OPTIONS.map(([value, text]) => (
              <Select.Item key={value} value={value}>
                {text}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>

        <Button
          size="small"
          variant="secondary"
          isLoading={downloading}
          disabled={downloading}
          onClick={handleExport}
        >
          <ArrowDown />
          Export Orders CSV
        </Button>
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "order.list.before",
})

export default OrderExportWidget
