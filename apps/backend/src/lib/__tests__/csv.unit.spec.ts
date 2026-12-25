import { buildCsv, escapeCsvCell } from "../csv"

describe("CSV export serializer", () => {
  it("quotes commas, quotes, and newlines per RFC-4180", () => {
    expect(escapeCsvCell('Vase, "Large"')).toBe('"Vase, ""Large"""')
    expect(escapeCsvCell("Line 1\nLine 2")).toBe('"Line 1\nLine 2"')
    expect(escapeCsvCell(null)).toBe("")
    expect(escapeCsvCell(undefined)).toBe("")
  })

  it("preserves Bangladesh +880 phone numbers and negative numbers without mangling", () => {
    expect(escapeCsvCell("+8801712345678")).toBe("+8801712345678")
    expect(escapeCsvCell("+880 1712-345678")).toBe("+880 1712-345678")
    expect(escapeCsvCell(-250.5)).toBe("-250.5")
  })

  it("neutralizes spreadsheet formula-injection payloads", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0")
    expect(escapeCsvCell("@SUM(A1:A5)")).toBe("'@SUM(A1:A5)")
    expect(escapeCsvCell("+A1+B1")).toBe("'+A1+B1")
    expect(escapeCsvCell("-A1+B1")).toBe("'-A1+B1")
  })

  it("prepends UTF-8 BOM by default so Excel opens Unicode and Bengali cleanly", () => {
    const csv = buildCsv(
      [
        { header: "Name", value: (r: { name: string; phone: string }) => r.name },
        { header: "Phone", value: (r) => r.phone },
      ],
      [{ name: "বুনো হোম ডেকোর", phone: "+8801700000000" }]
    )
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toBe("\uFEFFName,Phone\r\nবুনো হোম ডেকোর,+8801700000000")
  })
})
