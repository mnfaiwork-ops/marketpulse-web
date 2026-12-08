const fs = require('fs')
const { unzipSync, zipSync, strFromU8, strToU8 } = require('fflate')
const { REPORT_TEMPLATE_BASE64 } = require('./retentionReportTemplateData')
const { buildReportCells, chartSeriesNames } = require('./retentionReport')

// Fills the bundled A1 template by editing its sheet XML directly. The `xlsx` package would drop
// the charts and most formatting on a round trip; here those parts are never touched.
const SHEET_PATH = 'xl/worksheets/sheet2.xml'

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function cellXml(ref, style, cell) {
  const s = style ? ` s="${style}"` : ''
  if (cell.f != null) return `<c r="${ref}"${s}><f>${escapeXml(cell.f)}</f><v>${cell.v}</v></c>`
  if (typeof cell.v === 'string') {
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell.v)}</t></is></c>`
  }
  return `<c r="${ref}"${s}><v>${cell.v}</v></c>`
}

/** Replaces each listed cell, keeping its style. A cell missing from the sheet is a hard error. */
function patchSheetXml(xml, cells) {
  const seen = new Set()
  const out = xml.replace(/<c r="([A-Z]+\d+)"((?:\s[a-z]+="[^"]*")*)\s*(?:\/>|>[\s\S]*?<\/c>)/g, (whole, ref, attrs) => {
    const cell = cells.get(ref)
    if (!cell) return whole
    seen.add(ref)
    return cellXml(ref, attrs.match(/s="(\d+)"/)?.[1] ?? '', cell)
  })
  const missing = [...cells.keys()].filter(r => !seen.has(r))
  if (missing.length) throw new Error(`Template tidak punya sel ${missing.join(', ')}`)
  return out
}

function patchChartNames(xml, names) {
  let i = 0
  return xml.replace(/<c:tx><c:v>[^<]*<\/c:v><\/c:tx>/g, () => `<c:tx><c:v>${escapeXml(names[i++] ?? '')}</c:v></c:tx>`)
}

function buildReportWorkbook(model) {
  const files = unzipSync(new Uint8Array(Buffer.from(REPORT_TEMPLATE_BASE64, 'base64')))
  files[SHEET_PATH] = strToU8(patchSheetXml(strFromU8(files[SHEET_PATH]), buildReportCells(model)))
  for (const [path, names] of Object.entries(chartSeriesNames(model))) {
    files[path] = strToU8(patchChartNames(strFromU8(files[path]), names))
  }
  return zipSync(files, { level: 6 })
}

function exportReportXlsx(model, savePath) {
  fs.writeFileSync(savePath, Buffer.from(buildReportWorkbook(model)))
  return { saved: true, path: savePath }
}

module.exports = { buildReportWorkbook, exportReportXlsx, patchSheetXml }
