const MAX_LINE_WIDTH_RATIO = 0.82
const MAX_BLOCK_HEIGHT_RATIO = 0.82
const LINE_HEIGHT_RATIO = 1.08
const MIN_FONT_SIZE = 9
const MAX_FONT_SIZE = 42
const VERTICAL_MAX_FONT_SIZE = 28
const VERTICAL_MIN_FONT_SIZE = 9
const VERTICAL_FILL_RATIO = 0.78
const FALLBACK_CHAR_WIDTH_RATIO = 0.64

let measureContext
let measureBox

function getMeasureContext(fontSize, font, weight = 700, italic = false) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  if (!measureContext) {
    const canvas = document.createElement('canvas')
    measureContext = canvas.getContext('2d')
  }
  if (!measureContext) return null
  measureContext.font = `${italic ? 'italic ' : ''}${weight} ${fontSize}px ${font}`
  return measureContext
}

function measureWidth(value, fontSize, font, weight = 700, italic = false) {
  const context = getMeasureContext(fontSize, font, weight, italic)
  if (context) return context.measureText(value).width
  return Array.from(value).length * fontSize * FALLBACK_CHAR_WIDTH_RATIO
}

// Elemen tersembunyi dengan tipografi yang sama seperti span preview, supaya pemenggalan
// baris diukur oleh mesin layout browser yang sama dengan yang menggambar teksnya.
function getMeasureBox() {
  if (measureBox?.isConnected) return measureBox
  if (typeof document === 'undefined' || !document.body) return null
  measureBox = document.createElement('div')
  measureBox.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;box-sizing:content-box;margin:0;padding:0;border:0;white-space:normal;overflow-wrap:normal;word-break:normal;text-align:left;'
  document.body.appendChild(measureBox)
  return measureBox
}

export function typesetText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toUpperCase()
}

export function wrapWords(words, maxWidth, measure) {
  const lines = []
  let line = ''
  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word
    if (line && measure(candidate) > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  })
  if (line) lines.push(line)
  return lines
}

// maxFontSize > 0 = preset ukuran pilihan pengguna; tetap mengecil kalau tidak muat di bubble.
// Di browser hasilnya { text: teks utuh (dibungkus CSS), fontSize }; fallback tanpa DOM mengembalikan teks ber-\n.
export function measureTypeset(text, width, height, vertical = false, font = 'Arial, sans-serif', maxFontSize = 0, weight = 700, italic = false) {
  const value = typesetText(text)
  if (!value) return { text: '', fontSize: 12, lineHeight: 1.1 }

  if (vertical) {
    const characters = Array.from(value.replace(/\s/g, ''))
    const fontSize = Math.max(
      VERTICAL_MIN_FONT_SIZE,
      Math.min(maxFontSize || VERTICAL_MAX_FONT_SIZE, (height / Math.max(characters.length, 1)) * VERTICAL_FILL_RATIO),
    )
    return { text: characters.join('\n'), fontSize, lineHeight: 1.02 }
  }

  const maxWidth = Math.max(20, width * MAX_LINE_WIDTH_RATIO)
  const maxHeight = height * MAX_BLOCK_HEIGHT_RATIO
  const startFontSize = maxFontSize > 0
    ? Math.max(MIN_FONT_SIZE, maxFontSize)
    : Math.min(MAX_FONT_SIZE, Math.max(10, height * 0.22))

  const box = getMeasureBox()
  if (box) {
    box.style.width = `${maxWidth}px`
    box.style.fontFamily = font
    box.style.fontWeight = String(weight)
    box.style.fontStyle = italic ? 'italic' : 'normal'
    box.style.lineHeight = String(LINE_HEIGHT_RATIO)
    box.textContent = value
    for (let fontSize = startFontSize; fontSize >= MIN_FONT_SIZE; fontSize -= 1) {
      box.style.fontSize = `${fontSize}px`
      // Toleransi 0.5px untuk pembulatan sub-pixel layout; tingginya dikurangi 0.5px agar tidak mepet lalu terpotong.
      const fitsWidth = box.scrollWidth <= box.clientWidth + 0.5
      const fitsHeight = box.getBoundingClientRect().height <= maxHeight - 0.5
      if (fitsWidth && fitsHeight) return { text: value, fontSize, lineHeight: LINE_HEIGHT_RATIO }
    }
    return { text: value, fontSize: MIN_FONT_SIZE, lineHeight: LINE_HEIGHT_RATIO }
  }

  // Fallback tanpa DOM (dipakai unit test): bungkus per kata dan cek tinggi hasilnya.
  const words = value.split(' ')
  const minLines = wrapWords(words, maxWidth, (candidate) => measureWidth(candidate, MIN_FONT_SIZE, font, weight, italic))
  let best = { text: minLines.join('\n'), fontSize: MIN_FONT_SIZE, lineHeight: LINE_HEIGHT_RATIO }

  for (let fontSize = startFontSize; fontSize >= MIN_FONT_SIZE; fontSize -= 1) {
    const measure = (candidate) => measureWidth(candidate, fontSize, font, weight, italic)
    const lines = wrapWords(words, maxWidth, measure)
    const lineHeight = fontSize * LINE_HEIGHT_RATIO
    const widest = lines.reduce((max, line) => Math.max(max, measure(line)), 0)
    if (lines.length * lineHeight <= maxHeight && widest <= maxWidth) {
      best = { text: lines.join('\n'), fontSize, lineHeight: LINE_HEIGHT_RATIO }
      break
    }
  }

  return best
}

// Untuk export canvas: tentukan baris-baris teks pada ukuran font yang sudah dipilih.
export function typesetLines(text, fontSize, width, font = 'Arial, sans-serif', weight = 700, italic = false) {
  const value = typesetText(text)
  if (!value) return []
  const maxWidth = Math.max(20, width * MAX_LINE_WIDTH_RATIO)
  return wrapWords(value.split(' '), maxWidth, (candidate) => measureWidth(candidate, fontSize, font, weight, italic))
}
