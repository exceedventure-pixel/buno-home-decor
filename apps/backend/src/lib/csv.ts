/**
 * RFC-4180 CSV serializer with UTF-8 BOM and spreadsheet formula-injection protection.
 *
 * - Prepends `\uFEFF` (UTF-8 BOM) so Microsoft Excel opens Unicode / Bengali names and symbols
 *   cleanly without garbled characters.
 * - Neutralizes cells starting with formula triggers (`=`, `@`, `\t`, `\r`, or `+`/`-` when the
 *   value is NOT a plain number or phone number like `+8801712345678` or `-150`).
 */

const SAFE_NUMERIC_OR_PHONE_RE = /^[+-]?\d[\d\s().-]*$/

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ""

  let str =
    value instanceof Date
      ? value.toISOString()
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value)

  // Guard against CSV / spreadsheet formula injection while keeping phone numbers (+880...) and
  // negative numbers (-120.50) clean and unprefixed.
  if (str.length > 0) {
    const first = str[0]
    const isFormulaTrigger =
      first === "=" ||
      first === "@" ||
      first === "\t" ||
      first === "\r" ||
      ((first === "+" || first === "-") && !SAFE_NUMERIC_OR_PHONE_RE.test(str.trim()))

    if (isFormulaTrigger) {
      str = `'${str}`
    }
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }

  return str
}

export type CsvColumn<T> = {
  header: string
  value: (row: T) => unknown
}

export function buildCsv<T>(
  columns: readonly CsvColumn<T>[],
  rows: readonly T[],
  opts?: { bom?: boolean }
): string {
  const includeBom = opts?.bom !== false
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(",")
  const bodyLines = rows.map((row) =>
    columns.map((col) => escapeCsvCell(col.value(row))).join(",")
  )
  const content = [headerLine, ...bodyLines].join("\r\n")
  return includeBom ? `\uFEFF${content}` : content
}
