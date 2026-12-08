// ESM, and the .mjs extension is load-bearing. Vite's dev server serves files
// under src/ untransformed, so a CommonJS module here renders the screen that
// imports it blank at runtime even though the production build succeeds. The
// test suite runs under CommonJS and reaches this through a dynamic import().
//
// Validated against the white chart surface, not chosen by eye. A palette
// validator (external to this repo) checked these four hues against
// #FFFFFF in both normal and deuteranopia vision and reported ALL CHECKS
// PASS — worst adjacent pair ΔE 24.4 deutan / 27.3 normal.
//
// These are the same hues the rest of the app already uses (MP.accent,
// MP.seg.Active.fg, MP.seg['At-risk'].fg, MP.brand.Amura.fg), so a CS colour
// never collides with a segment or brand badge sitting beside it.
export const CS_COLORS = ['#0D9373', '#1D4ED8', '#C2410C', '#7C3AED']

// A fifth operator is deliberately grey rather than a fifth hue. Past four
// series the chart should become small multiples, and grey makes that obvious
// instead of hiding it behind a colour that looks intentional.
export const FALLBACK_COLOR = '#9CA3AF'

/**
 * Map every operator to a colour, stable for a given roster.
 *
 * Callers MUST pass the full operator roster — every user, not the subset a
 * filter left visible. Colour follows the person, so a filter that hides one
 * operator must never repaint the others.
 *
 * @param {string[]} roster every known operator username
 * @returns {Object<string, string>}
 */
export function assignCsColors(roster) {
  const unique = [...new Set(roster || [])].sort((a, b) => String(a).localeCompare(String(b)))
  const map = {}
  unique.forEach((username, i) => {
    map[username] = i < CS_COLORS.length ? CS_COLORS[i] : FALLBACK_COLOR
  })
  return map
}

export function csColor(map, username) {
  return (map && map[username]) || FALLBACK_COLOR
}
