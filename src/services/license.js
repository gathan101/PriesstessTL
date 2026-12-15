// Aktivasi lisensi Supporter lewat portal web (Cloudflare Worker + D1).
export const LICENSE_API = import.meta.env?.VITE_LICENSE_API || 'https://daikantl.my.id/api/license/verify'
export const GRACE_DAYS = 7
const STORAGE_KEY = 'daikantl_license'
const DAY = 24 * 60 * 60 * 1000

export const normalizeKey = (key) => String(key || '').trim().toUpperCase()
export const isValidFormat = (key) => /^DAIKAN-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalizeKey(key))

// cache = { key, status, planId, expiresAt, checkedAt }. Supporter kalau server terakhir bilang
// 'active', belum lewat expiresAt, dan cek terakhir masih dalam masa toleransi offline.
// shortcut: cache di localStorage bisa diedit lewat devtools; cukup untuk tugas, bukan DRM.
export function isSupporter(cache, now = Date.now()) {
  if (!cache || cache.status !== 'active') return false
  if (new Date(cache.expiresAt).getTime() < now) return false
  return now - new Date(cache.checkedAt).getTime() < GRACE_DAYS * DAY
}

export function loadLicense() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) } catch { return null }
}

export function clearLicense() { localStorage.removeItem(STORAGE_KEY) }

export async function verifyLicense(key, fetchImpl = fetch) {
  const normalized = normalizeKey(key)
  if (!isValidFormat(normalized)) throw new Error('Format key salah. Contoh: DAIKAN-XXXX-XXXX-XXXX.')
  let res
  try {
    res = await fetchImpl(LICENSE_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: normalized }) })
  } catch {
    throw new Error('Tidak bisa menghubungi server lisensi. Cek koneksi internet.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error('Server lisensi menolak permintaan.')
  const cache = { key: normalized, status: data.status, planId: data.planId || null, expiresAt: data.expiresAt || null, checkedAt: new Date().toISOString() }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
  return cache
}
