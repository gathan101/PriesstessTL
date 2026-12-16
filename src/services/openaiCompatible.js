import { fetchWithTimeout, parseVisionJson } from './gemini'

const MAX_RETRIES = 3
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

const endpoint = (baseUrl) => {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '')
  return /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`
}

function errorMessage(data, status) {
  if (data?.error?.message) return data.error.message
  if (status === 401 || status === 403) return 'API key ditolak oleh provider.'
  if (status === 429) return 'Batas penggunaan provider tercapai. Tunggu sebentar lalu coba lagi.'
  if (status >= 500) return 'Server provider sedang sibuk. Coba lagi beberapa saat.'
  return `Provider menolak permintaan (HTTP ${status}).`
}

const messageText = (content) => (Array.isArray(content)
  ? content.map((part) => part?.text || '').join('')
  : String(content || '')).trim()

async function chatCompletion(config, payload, onStatus = () => {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`
  const request = { method: 'POST', headers, body: JSON.stringify({ model: config.model, ...payload }) }
  const url = endpoint(config.baseUrl)

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    let response
    let data
    try {
      response = await fetchWithTimeout(url, request)
      data = await response.json().catch(() => ({}))
    } catch (error) {
      if (error?.code === 'timeout') throw error
      if (attempt === MAX_RETRIES) throw new Error('Koneksi ke provider gagal. Periksa internet lalu coba lagi.')
      const seconds = 2 ** attempt
      onStatus(`Koneksi bermasalah - mencoba lagi dalam ${seconds} dtk (${attempt + 1}/${MAX_RETRIES})`)
      await wait(seconds * 1000)
      continue
    }
    if (response.ok) return data
    if (!RETRYABLE_STATUS.has(response.status) || attempt === MAX_RETRIES) throw new Error(errorMessage(data, response.status))
    const retryAfter = Number(response.headers.get('Retry-After'))
    const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 30) : 2 ** attempt
    onStatus(`Provider sibuk - mencoba lagi dalam ${seconds} dtk (${attempt + 1}/${MAX_RETRIES})`)
    await wait(seconds * 1000)
  }
  return {}
}

// Kompatibel dengan API OpenAI: OpenAI resmi, OpenRouter, Groq, LM Studio, Ollama (/v1), dan lainnya.
export async function translateTextCompatible(config, text, prompt = '', onStatus = () => {}) {
  if (!text?.trim()) return ''
  const data = await chatCompletion(config, {
    temperature: 0.4,
    max_tokens: 512,
    messages: [
      { role: 'system', content: `${prompt || 'Terjemahkan secara natural.'}\nBalas hanya hasil terjemahan tanpa penjelasan.` },
      { role: 'user', content: text },
    ],
  }, onStatus)
  return messageText(data?.choices?.[0]?.message?.content)
}

export async function translateCropVisionCompatible(config, cropDataUrl, prompt = '', onStatus = () => {}) {
  if (!cropDataUrl?.includes(',')) return { original: '', translated: '' }
  const data = await chatCompletion(config, {
    temperature: 0.25,
    max_tokens: 512,
    messages: [
      {
        role: 'system',
        content: `${prompt || 'Terjemahkan teks Jepang manga ke Bahasa Indonesia secara natural.'}\nKamu menerima satu crop area manga. Baca hanya teks yang benar-benar terlihat. Jika tidak ada teks dialog, balas SKIP. Balas JSON valid saja dengan format {"original":"teks Jepang", "translated":"terjemahan Bahasa Indonesia"}.`,
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Baca dan terjemahkan teks pada crop ini.' },
          { type: 'image_url', image_url: { url: cropDataUrl } },
        ],
      },
    ],
  }, onStatus)
  return parseVisionJson(messageText(data?.choices?.[0]?.message?.content))
}

export async function testCompatibleKey(config, onStatus = () => {}) {
  return translateTextCompatible(config, 'こんにちは', 'Terjemahkan secara natural ke Bahasa Indonesia.', onStatus)
}
