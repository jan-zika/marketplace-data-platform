// The view is kept in the address so a view can be linked, reloaded and captured for a screenshot:
//   ?view=seller|buyer|both  &metric=count|value|distance|freight  &cities=sao paulo|sp,rio de janeiro|rj
//   &per=150 (routes per selected city)  &top=50 (the top routes of the whole country, instead of cities)
//   &theme=dark|light
// Without any of these the app opens on DEFAULTS: the routes of the largest seller city, so the first thing a
// visitor sees is the trade routes and not a map of dots.
export const METRICS = ['count', 'value', 'distance', 'freight']
const VIEWS = ['seller', 'buyer', 'both']
const DEFAULTS = { view: 'seller', metric: 'count', cities: ['sao paulo|sp'], per: 150, top: 0, theme: 'dark' }

const clampInt = (raw, min, max, step, fallback) => {
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n / step) * step))
}

export function readUrlState() {
  const q = new URLSearchParams(window.location.search)
  const known = ['view', 'metric', 'cities', 'per', 'top', 'theme'].some(k => q.has(k))
  if (!known) return { ...DEFAULTS }
  const view = VIEWS.includes(q.get('view')) ? q.get('view') : DEFAULTS.view
  let metric = METRICS.includes(q.get('metric')) ? q.get('metric') : DEFAULTS.metric
  if (view === 'both' && METRICS.indexOf(metric) > 1) metric = 'value' // "Both" has only count and value
  return {
    view,
    metric,
    cities: (q.get('cities') || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean).slice(0, 12),
    per: clampInt(q.get('per') ?? 50, 5, 500, 5, 50),
    top: q.has('top') ? clampInt(q.get('top'), 10, 100, 10, 50) : 0,
    theme: q.get('theme') === 'light' ? 'light' : 'dark',
  }
}

export function writeUrlState({ view, metric, cities, per, top, theme }) {
  const q = new URLSearchParams()
  q.set('view', view)
  q.set('metric', metric)
  if (top) q.set('top', String(top))
  else {
    if (cities.length) q.set('cities', cities.slice(0, 12).join(','))
    q.set('per', String(per))
  }
  if (theme === 'light') q.set('theme', 'light')
  const next = `${window.location.pathname}?${q.toString()}`
  if (next !== window.location.pathname + window.location.search) window.history.replaceState(null, '', next)
}
