import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MapContainer, TileLayer, CircleMarker, Polyline,
  Tooltip, LayerGroup, useMap, useMapEvents,
} from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

// Esri Canvas basemaps: free with attribution, no API key. Base and labels are separate layers.
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/'
const TILES = {
  dark:  [ESRI + 'World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',  ESRI + 'World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
  light: [ESRI + 'World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', ESRI + 'World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
}
const ATTR = 'Tiles &copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors'

const BRAZIL_CENTER = [-14.2, -51.9]
const BRAZIL_ZOOM   = 4
// Phones fit the country to the map width instead of using the fixed desktop zoom.
const BRAZIL_BOUNDS = [[-33.8, -74.0], [5.3, -33.4]]

// Normalised 0→1 → HSL gradient blue→red
function intensityColor(norm) {
  const hue = Math.round(220 - norm * 220)
  const sat = 80 + norm * 20
  const lit  = 45 + norm * 15
  return `hsl(${hue},${sat}%,${lit}%)`
}

function cityKey(c) {
  return c.city_key || `${c.city}|${c.state}`
}

// Position of a value between min and max on a log scale, 0 to 1. Sizes and colors both use it: order counts
// span four orders of magnitude (one city has 23,853 orders, most have a handful), so on a linear scale every
// circle and every route but the largest took the lowest color.
function logNorm(value, min, max) {
  if (max <= min) return 0.5
  const n = (Math.log1p(value) - Math.log1p(min)) / (Math.log1p(max) - Math.log1p(min))
  return Math.min(1, Math.max(0, n))
}

// Log-scale radius: 4–28px
function cityRadius(value, min, max) {
  if (max <= min) return 8
  return 4 + logNorm(value, min, max) * 24
}

// Route line weight: 1–6px, on the same log scale as the route colors
function routeWeight(norm) {
  return 1 + norm * 5
}

// Invalidate map size when the container resizes (handles divider drag)
function MapResizer({ containerRef }) {
  const map = useMap()
  useEffect(() => {
    if (!containerRef?.current) return
    const obs = new ResizeObserver(() => { map.invalidateSize() })
    obs.observe(containerRef.current)
    return () => obs.disconnect()
  }, [map, containerRef])
  return null
}

// Fly to last-added selected city
function FlyToSelected({ cities, selectedOrder }) {
  const map = useMap()
  // Start from the selection the app opened with, so the opening view is framed by FitRoutes, not flown to.
  const prevSize = useRef(selectedOrder.length)
  useEffect(() => {
    if (selectedOrder.length !== prevSize.current + 1) { prevSize.current = selectedOrder.length; return }
    prevSize.current = selectedOrder.length
    const newestKey = selectedOrder[0]
    const city = cities.find(c => cityKey(c) === newestKey)
    if (!city?.lat || !city?.lng) return
    map.flyTo([city.lat, city.lng], Math.max(map.getZoom(), 6), { duration: 0.6 })
  }, [selectedOrder.length])
  return null
}

// Frame the map on the routes shown. On every screen: once, for the view the app opens with. On phones also on
// every change of the selection, because a phone cannot show a city close up and its far routes at once
// (the desktop flies to the newest city instead, FlyToSelected). With no routes a phone frames the country.
function FitRoutes({ routes, mobile, trigger }) {
  const map = useMap()
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current && !mobile) return
    const pts = []
    for (const r of routes) {
      if (!r.seller_lat || !r.seller_lng || !r.customer_lat || !r.customer_lng) continue
      pts.push([r.seller_lat, r.seller_lng], [r.customer_lat, r.customer_lng])
    }
    map.invalidateSize()
    if (pts.length >= 2) {
      map.fitBounds(pts, { padding: mobile ? [22, 22] : [48, 48], maxZoom: 8, animate: opened.current, duration: 0.6 })
    } else if (mobile) {
      map.fitBounds(BRAZIL_BOUNDS, { padding: [10, 10], animate: opened.current })
    }
    opened.current = true
  }, [trigger, mobile])
  return null
}

// Phones: no "Leaflet" prefix in the attribution (the tile credit must stay and needs the width).
function CompactAttribution({ mobile }) {
  const map = useMap()
  useEffect(() => { map.attributionControl?.setPrefix(mobile ? false : 'Leaflet') }, [map, mobile])
  return null
}

// The zoom level, for circle sizes on phones.
function ZoomWatcher({ onZoom }) {
  const map = useMapEvents({ zoomend: () => onZoom(map.getZoom()) })
  useEffect(() => { onZoom(map.getZoom()) }, [])
  return null
}

// Close all open tooltips when the map is dragged
function DragTooltipClearer() {
  const map = useMapEvents({
    dragstart: () => { map.closePopup(); map.eachLayer(l => { if (l.closeTooltip) l.closeTooltip() }) },
  })
  return null
}

const fmt  = (n) => n != null ? Number(n).toLocaleString() : '—'
const fmtR = (n) => n != null
  ? `R$ ${Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  : '—'

export default function BrazilMap({
  cities, routes, selectedKeys, selectedOrder, onCityClick,
  activeLayer, showAllRoutes, topRoutes, routesPerCity, onRoutesShown, onVisibleRoutes, viewMode, isShowAllActive, mobile = false,
  darkMode = true, onToggleDark,
}) {
  const mapRef = useRef(null)
  const [zoom, setZoom] = useState(BRAZIL_ZOOM)
  // Phones: the desktop circle sizes (4 to 28 px) merge into one blob when the whole country is 390 px wide, so
  // circles shrink with the zoom level: 40 percent with the country in view, full size from zoom 7.
  const sizeFactor = mobile ? Math.min(1, Math.max(0.4, 0.4 + (zoom - 3.5) * 0.17)) : 1

  const anySelected = selectedKeys.size > 0

  // Circle size & color scale — only include cities that will actually be rendered
  const renderedCities = cities.filter(c => {
    if (!c.lat || !c.lng) return false
    if (viewMode === 'seller' && c.seller_order_count === 0) return false
    if (viewMode === 'buyer'  && c.buyer_order_count  === 0) return false
    return true
  })
  const sizeValues = renderedCities.map(c => c[activeLayer] ?? 0).filter(v => v > 0)
  const sizeMin = sizeValues.length ? Math.min(...sizeValues) : 0
  const sizeMax = sizeValues.length ? Math.max(...sizeValues) : 1

  function cityColor(c) {
    return intensityColor(logNorm(c[activeLayer] ?? 0, sizeMin, sizeMax))
  }

  // Map active layer → route sort field
  const routeSortKey = (() => {
    if (activeLayer.includes('order_count'))                                     return 'order_count'
    if (activeLayer.includes('revenue') || activeLayer.includes('spend') || activeLayer.includes('gmv')) return 'total_revenue'
    if (activeLayer.includes('distance'))                                        return 'avg_distance_km'
    if (activeLayer.includes('freight'))                                         return 'avg_freight'
    return 'order_count'
  })()

  const visibleRoutes = useMemo(() => {
    const sortDesc = (arr) => [...arr].sort((a, b) => (b[routeSortKey] ?? 0) - (a[routeSortKey] ?? 0))

    if (showAllRoutes) return sortDesc(routes).slice(0, topRoutes)
    if (!anySelected)  return []

    const lowerKeys = new Set([...selectedKeys].map(k => k.toLowerCase()))
    const byCity = {}
    for (const r of routes) {
      const sk = r.seller_key   || `${r.seller_city}|${r.seller_state}`.toLowerCase()
      const ck = r.customer_key || `${r.customer_city}|${r.customer_state}`.toLowerCase()
      let matchKey = null
      if      (viewMode === 'buyer' && lowerKeys.has(ck))                       matchKey = ck
      else if (viewMode === 'both'  && (lowerKeys.has(sk) || lowerKeys.has(ck))) matchKey = sk
      else if (lowerKeys.has(sk))                                                matchKey = sk
      if (!matchKey) continue
      if (!byCity[matchKey]) byCity[matchKey] = []
      byCity[matchKey].push(r)
    }
    const result = []
    for (const cr of Object.values(byCity)) result.push(...sortDesc(cr).slice(0, routesPerCity))
    return result
  }, [routes, selectedKeys, showAllRoutes, viewMode, topRoutes, routesPerCity, routeSortKey])

  useEffect(() => { onRoutesShown(visibleRoutes.length) }, [visibleRoutes.length])
  useEffect(() => { onVisibleRoutes(visibleRoutes) }, [visibleRoutes])

  // Route color and thickness: log position between the smallest and the largest route shown, so the whole
  // gradient is used whatever the selection.
  const routeVals = visibleRoutes.map(r => r[routeSortKey] ?? 0)
  const routeMax = routeVals.length ? Math.max(...routeVals) : 1
  const routeMin = routeVals.length ? Math.min(...routeVals) : 0
  const routeNorm = (r) => logNorm(r[routeSortKey] ?? 0, routeMin, routeMax)

  // Cities to show in show-all mode: only those in visible routes
  const activeRouteKeys = useMemo(() => {
    if (!showAllRoutes || visibleRoutes.length === 0) return null
    const keys = new Set()
    for (const r of visibleRoutes) {
      keys.add(r.seller_key   || `${r.seller_city}|${r.seller_state}`.toLowerCase())
      keys.add(r.customer_key || `${r.customer_city}|${r.customer_state}`.toLowerCase())
    }
    return keys
  }, [showAllRoutes, visibleRoutes])

  // Destination endpoint circles
  const visibleDestinations = useMemo(() => {
    if (visibleRoutes.length === 0) return []
    const seen = new Set()
    const result = []
    for (const r of visibleRoutes) {
      if (!r.customer_lat || !r.customer_lng) continue
      const k = r.customer_key || `${r.customer_city}|${r.customer_state}`.toLowerCase()
      if (!seen.has(k)) {
        seen.add(k)
        result.push({ lat: r.customer_lat, lng: r.customer_lng, city: r.customer_city, state: r.customer_state, key: k })
      }
    }
    return result
  }, [visibleRoutes])

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div ref={mapRef} style={{ flex: 1, position: 'relative' }}>
        {mobile && (
          <div className="m-legend" aria-label="Color scale, low to high">
            <span>low</span>
            <span className="m-legend-bar" />
            <span>high</span>
          </div>
        )}
        <MapContainer
          {...(mobile
            ? { bounds: BRAZIL_BOUNDS, boundsOptions: { padding: [10, 10] } }
            : { center: BRAZIL_CENTER, zoom: BRAZIL_ZOOM })}
          zoomSnap={0.25}
          style={{ height: '100%', width: '100%' }}
          boxZoom={false}
        >
          <TileLayer attribution={ATTR} url={TILES[darkMode ? 'dark' : 'light'][0]} key={darkMode ? 'dark' : 'light'} maxZoom={16} />
          <TileLayer url={TILES[darkMode ? 'dark' : 'light'][1]} key={darkMode ? 'dark-labels' : 'light-labels'} maxZoom={16} />
          <MapResizer containerRef={mapRef} />
          {!mobile && <FlyToSelected cities={cities} selectedOrder={selectedOrder} />}
          <FitRoutes routes={visibleRoutes} mobile={mobile}
            trigger={`${showAllRoutes ? 'top' : selectedOrder.join(',')}|${viewMode}`} />
          <CompactAttribution mobile={mobile} />
          <ZoomWatcher onZoom={setZoom} />
          <DragTooltipClearer />

          {/* ── Route lines ── */}
          {visibleRoutes.length > 0 && (
            <LayerGroup>
              {[...visibleRoutes].sort((a, b) => (a[routeSortKey] ?? 0) - (b[routeSortKey] ?? 0)).map((r, i) => {
                if (!r.seller_lat || !r.seller_lng || !r.customer_lat || !r.customer_lng) return null
                const norm = routeNorm(r)
                const w = routeWeight(norm)
                const color = intensityColor(norm)
                return (
                  <Polyline
                    key={i}
                    positions={[[r.seller_lat, r.seller_lng], [r.customer_lat, r.customer_lng]]}
                    pathOptions={{ color, weight: w, opacity: 0.35 + norm * 0.45, interactive: false }}
                  >
                    <Tooltip sticky>
                      <div style={{ fontWeight: 700 }}>{r.seller_city} → {r.customer_city}</div>
                      <div>{fmt(r.order_count)} orders · {fmt(r.avg_distance_km)} km</div>
                      <div>Avg freight: {fmtR(r.avg_freight)}</div>
                      <div>Revenue: {fmtR(r.total_revenue)}</div>
                    </Tooltip>
                  </Polyline>
                )
              })}
            </LayerGroup>
          )}

          {/* ── Destination endpoint circles ── */}
          {visibleDestinations.length > 0 && (
            <LayerGroup>
              {visibleDestinations.map(d => (
                <CircleMarker key={d.key} center={[d.lat, d.lng]} radius={mobile ? 3.5 : 5}
                  pathOptions={{ color: '#fff', weight: 1.5, fillColor: '#a0aec0', fillOpacity: 0.7, interactive: false }}
                />
              ))}
            </LayerGroup>
          )}

          {/* ── City circles ── */}
          <LayerGroup>
            {cities.map((c) => {
              if (!c.lat || !c.lng) return null
              if (viewMode === 'seller' && c.seller_order_count === 0) return null
              if (viewMode === 'buyer'  && c.buyer_order_count  === 0) return null
              if (activeRouteKeys && !activeRouteKeys.has(cityKey(c))) return null

              const key        = cityKey(c)
              const inSelection = selectedKeys.has(key)
              // Phones, top-routes view: every city on a shown route is in the selection; drawn with the white
              // ring and the extra size they would cover the lines, so there they keep their plain circle.
              const isSelected = inSelection && !(mobile && isShowAllActive)
              const isDimmed   = anySelected && !inSelection
              const val        = c[activeLayer] ?? 0
              const r          = Math.max(mobile ? 3 : 0, cityRadius(val, sizeMin, sizeMax) * sizeFactor)
              const fill       = cityColor(c)
              const hasSeller  = c.seller_order_count > 0
              const hasBuyer   = c.buyer_order_count  > 0

              return (
                <CircleMarker
                  key={key}
                  center={[c.lat, c.lng]}
                  radius={isSelected ? r + (mobile ? 2 : 4) : r}
                  pathOptions={{
                    color:       isSelected ? '#fff' : fill,
                    weight:      isSelected ? (mobile ? 1.5 : 2.5) : 1,
                    fillColor:   fill,
                    fillOpacity: isDimmed ? 0.15 : isSelected ? 0.95 : 0.75,
                    opacity:     isDimmed ? 0.3 : 1,
                  }}
                  eventHandlers={{ click: (e) => { e.originalEvent.stopPropagation(); onCityClick(c) } }}
                >
                  <Tooltip direction="top" permanent={false}>
                    <div style={{ fontWeight: 700 }}>{c.city} ({c.state})</div>
                    {(viewMode === 'seller' || viewMode === 'both') && hasSeller && <>
                      {viewMode === 'both' && <div style={{ color: 'var(--color-seller)', fontSize: 12, marginTop: 4 }}>As seller</div>}
                      <div>Order count: <strong>{fmt(c.seller_order_count)}</strong></div>
                      <div>Order value: {fmtR(c.seller_revenue)}</div>
                      <div>Avg freight: {fmtR(c.seller_avg_freight)}</div>
                      <div>Avg distance: {fmt(c.seller_avg_distance)} km</div>
                    </>}
                    {(viewMode === 'buyer' || viewMode === 'both') && hasBuyer && <>
                      {viewMode === 'both' && <div style={{ color: 'var(--color-buyer)', fontSize: 12, marginTop: 4 }}>As buyer</div>}
                      <div>Order count: <strong>{fmt(c.buyer_order_count)}</strong></div>
                      <div>Order value: {fmtR(c.buyer_spend)}</div>
                      <div>Avg freight: {fmtR(c.buyer_avg_freight)}</div>
                      <div>Avg distance: {fmt(c.buyer_avg_distance)} km</div>
                    </>}
                    <div style={{ color: 'var(--color-subtle)', fontSize: 12, marginTop: 3 }}>
                      {(mobile ? 'Tap' : 'Click') + (isShowAllActive ? ' to select this city' : isSelected ? ' to deselect' : ' to select')}
                    </div>
                  </Tooltip>
                </CircleMarker>
              )
            })}
          </LayerGroup>

        </MapContainer>
      </div>

      {/* Legend: a chip on the map on phones (the theme button is in the menu there), a bar under it on desktop */}
      {mobile ? null : (
        <div style={{
          display: 'flex', gap: '16px', padding: '5px 12px',
          background: 'var(--color-surface)', borderTop: '1px solid var(--color-border)',
          fontSize: '11px', alignItems: 'center', flexShrink: 0, flexWrap: 'wrap',
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ color: 'var(--color-muted)' }}>Color (circles & routes):</span>
            <span style={{
              display: 'inline-block', width: '60px', height: '10px', borderRadius: '3px',
              background: 'linear-gradient(to right, hsl(220,80%,45%), hsl(110,90%,50%), hsl(0,100%,50%))',
            }} />
            <span style={{ color: 'var(--color-muted)' }}>{`${activeLayer.replace(/_/g, ' ')} low→high`}</span>
          </span>
          <span style={{ marginLeft: 'auto' }}>
            <button onClick={onToggleDark} style={{ fontSize: '11px', padding: '2px 8px' }}>
              {darkMode ? '☀ Light' : '🌙 Dark'}
            </button>
          </span>
        </div>
      )}
    </div>
  )
}
