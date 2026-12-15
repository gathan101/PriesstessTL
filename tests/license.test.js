import { beforeEach, describe, expect, it } from 'vitest'
import { GRACE_DAYS, isSupporter, isValidFormat, loadLicense, verifyLicense } from '../src/services/license.js'

const DAY = 24 * 60 * 60 * 1000
const now = Date.parse('2026-12-16T00:00:00Z')
const cache = (over = {}) => ({ status: 'active', expiresAt: '2027-01-16T00:00:00Z', checkedAt: '2026-12-15T00:00:00Z', ...over })

beforeEach(() => {
  const store = {}
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v), removeItem: (k) => delete store[k] }
})

describe('isSupporter', () => {
  it('aktif selama status active, belum expired, dan masih dalam masa offline', () => {
    expect(isSupporter(cache(), now)).toBe(true)
  })
  it('menolak status selain active', () => {
    for (const status of ['expired', 'revoked', 'unknown']) expect(isSupporter(cache({ status }), now)).toBe(false)
    expect(isSupporter(null, now)).toBe(false)
  })
  it('menolak lisensi yang sudah lewat masa berlaku', () => {
    expect(isSupporter(cache({ expiresAt: '2026-12-01T00:00:00Z' }), now)).toBe(false)
  })
  it('menolak kalau cek terakhir lebih lama dari masa toleransi offline', () => {
    expect(isSupporter(cache({ checkedAt: new Date(now - (GRACE_DAYS - 1) * DAY).toISOString() }), now)).toBe(true)
    expect(isSupporter(cache({ checkedAt: new Date(now - (GRACE_DAYS + 1) * DAY).toISOString() }), now)).toBe(false)
  })
})

describe('verifyLicense', () => {
  it('validasi format sebelum memanggil server', async () => {
    expect(isValidFormat(' daikan-abcd-efgh-2345 ')).toBe(true)
    await expect(verifyLicense('asal', () => { throw new Error('tidak boleh dipanggil') })).rejects.toThrow('Format key salah')
  })
  it('menyimpan jawaban server ke cache lokal', async () => {
    const fake = async () => ({ ok: true, json: async () => ({ status: 'active', planId: 'pro-1', expiresAt: '2027-01-16T00:00:00Z' }) })
    const result = await verifyLicense('daikan-abcd-efgh-2345', fake)
    expect(result).toMatchObject({ key: 'DAIKAN-ABCD-EFGH-2345', status: 'active', planId: 'pro-1' })
    expect(loadLicense().key).toBe('DAIKAN-ABCD-EFGH-2345')
  })
  it('pesan jelas saat offline', async () => {
    await expect(verifyLicense('DAIKAN-ABCD-EFGH-2345', async () => { throw new TypeError('fetch failed') })).rejects.toThrow('Tidak bisa menghubungi')
  })
})
