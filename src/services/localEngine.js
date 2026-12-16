import * as ort from 'onnxruntime-web'
import { CLASS_NAMES, finalizeDetections } from './detection'

const DETECTOR_URL = 'https://huggingface.co/Liiesl/bubble-segment-onnx/resolve/main/koharu-yolo26s-seg.onnx'
const MODEL_TIMEOUT_MS = 120000
let detectorPromise

function makeInput(image, size = 1024) {
  const ratio = Math.min(size / image.width, size / image.height)
  const width = Math.round(image.width * ratio)
  const height = Math.round(image.height * ratio)
  const dx = Math.floor((size - width) / 2)
  const dy = Math.floor((size - height) / 2)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  context.fillStyle = 'rgb(114,114,114)'
  context.fillRect(0, 0, size, size)
  context.drawImage(image, dx, dy, width, height)
  const pixels = context.getImageData(0, 0, size, size).data
  const plane = size * size
  const data = new Float32Array(plane * 3)
  for (let index = 0; index < plane; index += 1) {
    data[index] = pixels[index * 4] / 255
    data[plane + index] = pixels[index * 4 + 1] / 255
    data[plane * 2 + index] = pixels[index * 4 + 2] / 255
  }
  return { data, ratio, dx, dy }
}

const MODEL_CACHE = 'daikantl-model-cache'
// Model ~70 MB; disimpan di Cache Storage supaya pembukaan aplikasi berikutnya tidak mengunduh ulang.
async function fetchModel(signal) {
  let cache = null
  let cached = null
  try {
    if (typeof caches !== 'undefined') cache = await caches.open(MODEL_CACHE)
    cached = await cache?.match(DETECTOR_URL)
  } catch { /* Cache Storage tidak tersedia di origin ini; lanjut unduh biasa */ }
  if (cached) return cached.arrayBuffer()
  const response = await fetch(DETECTOR_URL, { signal })
  if (!response.ok) throw new Error('Model detektor Koharu gagal diunduh.')
  const bytes = await response.arrayBuffer()
  try {
    cache?.put(DETECTOR_URL, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })).catch(() => {})
  } catch { /* abaikan kegagalan cache */ }
  return bytes
}

async function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS)
      try {
        const bytes = await fetchModel(controller.signal)
        return await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] })
      } finally {
        clearTimeout(timer)
      }
    })().catch((error) => {
      detectorPromise = null // jangan simpan kegagalan; Detect berikutnya mencoba unduh lagi
      if (error?.name === 'AbortError') throw new Error('Unduhan model detektor terlalu lama (timeout). Periksa koneksi lalu coba lagi.')
      throw error
    })
  }
  return detectorPromise
}

// Dipanggil saat aplikasi dibuka; unduh + siapkan model di latar belakang agar Detect pertama cepat.
export async function preloadDetector() {
  try { await getDetector() } catch { /* dicoba lagi saat pengguna menekan Detect */ }
}

// Satu bitmap per halaman dipakai ulang untuk semua crop bubble di halaman itu
// (sebelumnya createImageBitmap(file) diulang untuk tiap bubble).
let decodedPage = { file: null, image: null }
async function getPageBitmap(file) {
  if (decodedPage.file === file && decodedPage.image) return decodedPage.image
  decodedPage.image?.close?.()
  decodedPage.image = await createImageBitmap(file)
  decodedPage.file = file
  return decodedPage.image
}

export async function readCrop(file, bbox, onProgress = () => {}) {
  if (!file || file.size === 0) throw new Error('File gambar tidak tersedia untuk OCR.')
  onProgress('Memuat Manga OCR lokal...')
  const image = await getPageBitmap(file)
  const [left, top, width, height] = bbox
  const crop = document.createElement('canvas')
  crop.width = Math.max(1, Math.round(image.width * width / 100))
  crop.height = Math.max(1, Math.round(image.height * height / 100))
  crop.getContext('2d').drawImage(image, image.width * left / 100, image.height * top / 100, crop.width, crop.height, 0, 0, crop.width, crop.height)
  return crop.toDataURL('image/jpeg', 0.92)
}

export async function cropImageDataUrl(file, bbox, onProgress = () => {}) {
  if (!file || file.size === 0) throw new Error('File gambar tidak tersedia.')
  onProgress('Menyiapkan crop bubble...')
  const image = await getPageBitmap(file)
  const [left, top, width, height] = bbox
  const paddingX = Math.round(image.width * width / 100 * 0.08)
  const paddingY = Math.round(image.height * height / 100 * 0.08)
  const sx = Math.max(0, Math.round(image.width * left / 100) - paddingX)
  const sy = Math.max(0, Math.round(image.height * top / 100) - paddingY)
  const ex = Math.min(image.width, Math.round(image.width * (left + width) / 100) + paddingX)
  const ey = Math.min(image.height, Math.round(image.height * (top + height) / 100) + paddingY)
  const crop = document.createElement('canvas')
  crop.width = Math.max(1, ex - sx)
  crop.height = Math.max(1, ey - sy)
  crop.getContext('2d').drawImage(image, sx, sy, crop.width, crop.height, 0, 0, crop.width, crop.height)
  return crop.toDataURL('image/jpeg', 0.92)
}

export async function detectPage(file, onProgress = () => {}, options = {}) {
  if (file.size === 0) throw new Error('File gambar tidak tersedia untuk deteksi.')
  onProgress('Mengunduh / memuat Koharu detector...')
  const image = await getPageBitmap(file)
  const session = await getDetector()
  const { data, ratio, dx, dy } = makeInput(image)
  const tensor = new ort.Tensor('float32', data, [1, 3, 1024, 1024])
  const output = await session.run({ [session.inputNames[0]]: tensor })
  const values = output.output0.data
  const regions = []
  for (let offset = 0; offset < values.length; offset += 38) {
    const score = Number(values[offset + 4])
    const classId = Math.round(Number(values[offset + 5]))
    if (!CLASS_NAMES[classId] || classId === 0) continue
    const x1 = Math.max(0, (Number(values[offset]) - dx) / ratio)
    const y1 = Math.max(0, (Number(values[offset + 1]) - dy) / ratio)
    const x2 = Math.min(image.width, (Number(values[offset + 2]) - dx) / ratio)
    const y2 = Math.min(image.height, (Number(values[offset + 3]) - dy) / ratio)
    if (x2 <= x1 || y2 <= y1) continue
    regions.push({ type: CLASS_NAMES[classId], score, bbox: [x1, y1, x2, y2], original: '' })
  }
  const merged = finalizeDetections(regions, options)
  onProgress(`Deteksi lokal selesai: ${merged.length} area`)
  const pageWidth = image.width
  const pageHeight = image.height
  return { width: pageWidth, height: pageHeight, regions: merged }
}
