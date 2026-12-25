/**
 * Downloads a CSV (or binary file) from an `/admin/*` endpoint using both session cookies
 * and any stored JWT token, surfacing backend error messages (e.g. 403 RBAC reasons) cleanly.
 */
export async function downloadAdminCsv(path: string, fallbackFilename: string): Promise<void> {
  const token =
    (typeof window !== "undefined" &&
      (localStorage.getItem("_medusa_auth_token") || localStorage.getItem("medusa_auth_token"))) ||
    ""

  const res = await fetch(`/admin${path}`, {
    method: "GET",
    credentials: "include",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })

  if (!res.ok) {
    let message = `Export failed (${res.status})`
    try {
      const body = await res.json()
      const detail = body?.message || body?.error
      if (detail) message = typeof detail === "string" ? detail : JSON.stringify(detail)
    } catch {
      /* non-JSON response */
    }
    throw new Error(message)
  }

  let filename = fallbackFilename
  const disposition = res.headers.get("Content-Disposition")
  if (disposition) {
    const match = /filename="?([^";]+)"?/i.exec(disposition)
    if (match?.[1]) filename = match[1].trim()
  }

  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement("a")
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
}
