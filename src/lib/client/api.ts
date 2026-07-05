// Tiny browser-side helpers for the /api/data routes.

export async function loadData<T>(key: string): Promise<T | null> {
  const r = await fetch(`/api/data/${encodeURIComponent(key)}`);
  const j = await r.json();
  return j.ok ? (j.value as T | null) : null;
}

export async function saveData(
  key: string,
  value: unknown
): Promise<{ ok: boolean; error?: string }> {
  const r = await fetch(`/api/data/${encodeURIComponent(key)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value }),
  });
  return r.json();
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
