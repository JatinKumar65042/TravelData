import { useEffect, useState } from "react";
import { db } from "./firebase";
import { doc, getDoc, collection, getDocs, collectionGroup } from "firebase/firestore";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useRef } from "react";
import SimpleAnalytics from "./components/SimpleAnalytics";

// Simple data extraction based on the provided code reference
function normalizePoint(raw) {
  if (raw == null) return null;
  if (Array.isArray(raw) && raw.length >= 2) {
    const a0 = Number(raw[0]);
    const a1 = Number(raw[1]);
    if (Number.isFinite(a0) && Number.isFinite(a1)) {
      return { lat: a1, lng: a0 };
    }
  }
  if (typeof raw !== "object") return null;
  const num = (v) => (v == null ? null : Number(v));
  const pairs = [
    [raw.lat, raw.lng],
    [raw.lat, raw.lon],
    [raw.latitude, raw.longitude],
  ];
  for (const [la, lo] of pairs) {
    const lat = num(la);
    const lng = num(lo);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  for (const k of Object.keys(raw)) {
    const v = raw[k];
    if (v && typeof v === "object") {
      const p = normalizePoint(v);
      if (p) return p;
    }
  }
  return null;
}

function extractPointsFromData(data, fallbackMode) {
  const results = [];
  const arrays = [
    "points",
    "locations",
    "location",
    "location_history",
    "trajectory",
    "positions",
    "path",
    "coords",
    "coordinates",
  ];
  for (const key of arrays) {
    const val = data?.[key];
    if (Array.isArray(val)) {
      for (const raw of val) {
        const p = normalizePoint(raw);
        if (p) {
          p.mode = raw.mode || fallbackMode || "unknown";
          const ts = raw.timestamp || raw.created_at || raw.ts;
          p.timestamp = ts?.toDate ? ts.toDate().toISOString() : (ts || new Date().toISOString());
          p.speed = raw.speed || raw.speed_mps || 0;
          results.push(p);
        }
      }
    }
  }
  if (results.length === 0) {
    const p = normalizePoint(data);
    if (p) {
      p.mode = data.mode || fallbackMode || "unknown";
      const ts = data.timestamp || data.created_at || data.ts;
      p.timestamp = ts?.toDate ? ts.toDate().toISOString() : (ts || new Date().toISOString());
      p.speed = data.speed || data.speed_mps || 0;
      results.push(p);
    }
  }
  return results;
}

// Function to fit map bounds
function toBounds(points) {
  if (!points || points.length === 0) return null;
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p.lng) || !Number.isFinite(p.lat)) continue;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lng > maxLng) maxLng = p.lng;
    if (p.lat > maxLat) maxLat = p.lat;
  }
  if (!Number.isFinite(minLng)) return null;
  return [[minLng, minLat], [maxLng, maxLat]];
}

export default function MinimalApp() {
  const [points, setPoints] = useState([]);
  const [segments, setSegments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [viewMode, setViewMode] = useState("map"); // 'map', 'analytics'
  const [availableUsers, setAvailableUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const popupRef = useRef(null);
  const [showOD, setShowOD] = useState(false);
  const [odFlows, setOdFlows] = useState([]);

  // Simple data extraction function based on your reference code
  async function fetchUserData() {
    setLoading(true);
    setError(null);
    
    try {
      const merged = [];
      const modeNames = ["Walking", "Train", "Bus", "Bicycle", "Car", "Motorbike", "other"];

      const targetUserId = (selectedUserId || "").trim();
      if (targetUserId) {
        try {
          const userDoc = await getDoc(doc(db, "locations", targetUserId));
          if (userDoc.exists()) {
            const rootPts = extractPointsFromData(userDoc.data(), "unknown");
            for (const p of rootPts) merged.push(p);
          }
          for (const mode of modeNames) {
            try {
              const modeSnap = await getDocs(collection(db, "locations", targetUserId, mode));
              for (const d of modeSnap.docs) {
                const pts = extractPointsFromData(d.data(), mode);
                for (const p of pts) merged.push(p);
              }
            } catch {}
            try {
              const directDoc = await getDoc(doc(db, "locations", targetUserId, mode, "location_history"));
              if (directDoc.exists()) {
                const pts = extractPointsFromData(directDoc.data(), mode);
                for (const p of pts) merged.push(p);
              }
            } catch {}
          }
        } catch {}
      } else {
        for (const mode of modeNames) {
          try {
            const cgSnap = await getDocs(collectionGroup(db, mode));
            for (const d of cgSnap.docs) {
              const pts = extractPointsFromData(d.data(), mode);
              for (const p of pts) merged.push(p);
            }
          } catch {}
        }
        if (merged.length === 0) {
          try {
            const usersSnap = await getDocs(collection(db, "locations"));
            for (const userDoc of usersSnap.docs) {
              const rootPts = extractPointsFromData(userDoc.data(), "unknown");
              for (const p of rootPts) merged.push(p);
            }
          } catch {}
        }
      }

      if (merged.length === 0) {
        try {
          const targetUserId = (selectedUserId || "").trim();
          if (targetUserId) {
            const directRaw = await getDoc(doc(db, "raw_points", targetUserId));
            if (directRaw.exists()) {
              const pts = extractPointsFromData(directRaw.data(), "unknown");
              for (const p of pts) merged.push(p);
            }
          }
          if (merged.length === 0) {
            const rpSnap = await getDocs(collection(db, "raw_points"));
            for (const d of rpSnap.docs) {
              const pts = extractPointsFromData(d.data(), "unknown");
              for (const p of pts) merged.push(p);
            }
          }
        } catch {}
      }

      if (merged.length === 0) {
        setError("No location data found. Searched collections: locations, raw_points. Ensure documents contain arrays like locations/location/path or points.");
        setPoints([]);
        setSegments([]);
      } else {
        // Filter valid points and create segments
        const filtered = merged.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        
        // Create road segments based on frequent paths
        const roadSegments = createRoadSegments(filtered);

        setPoints(filtered);
        setSegments(roadSegments);
      }
    } catch (e) {
      console.error(e);
      setError("Error fetching data: " + e.message);
      setPoints([]);
      setSegments([]);
    } finally {
      setLoading(false);
    }
  }

  // Create road segments based on frequent paths
  function createRoadSegments(points) {
    if (points.length < 2) return [];

    const segments = [];
    const segmentUsage = {};

    // Group points by proximity to create segments
    for (let i = 0; i < points.length - 1; i++) {
      const start = points[i];
      const end = points[i + 1];
      
      // Create segment key based on grid coordinates
      const startGrid = `${Math.round(start.lat * 1000)},${Math.round(start.lng * 1000)}`;
      const endGrid = `${Math.round(end.lat * 1000)},${Math.round(end.lng * 1000)}`;
      const segmentKey = `${startGrid}->${endGrid}`;
      
      if (!segmentUsage[segmentKey]) {
        segmentUsage[segmentKey] = {
          count: 0,
          coordinates: [
            [start.lng, start.lat],
            [end.lng, end.lat]
          ],
          avgSpeed: 0,
          totalSpeed: 0
        };
      }
      
      segmentUsage[segmentKey].count++;
      segmentUsage[segmentKey].totalSpeed += (start.speed + end.speed) / 2;
      segmentUsage[segmentKey].avgSpeed = segmentUsage[segmentKey].totalSpeed / segmentUsage[segmentKey].count;
    }

    // Convert to segments with congestion levels
    Object.keys(segmentUsage).forEach(key => {
      const usage = segmentUsage[key];
      const congestion = calculateCongestion(usage.avgSpeed, usage.count);
      
      segments.push({
        id: key,
        coordinates: usage.coordinates,
        congestion: congestion,
        usage_count: usage.count,
        avg_speed: usage.avgSpeed
      });
    });

    return segments;
  }

  // Simple congestion calculation
  function calculateCongestion(avgSpeed, usageCount) {
    // Base congestion on speed (lower speed = higher congestion)
    let congestion = 0;
    if (avgSpeed < 2) congestion = 0.8; // Very slow = high congestion (red)
    else if (avgSpeed < 5) congestion = 0.5; // Slow = medium congestion (orange)
    else congestion = 0.2; // Normal speed = low congestion (green)

    // Adjust based on usage frequency - frequent paths get red color
    if (usageCount > 10) congestion = Math.min(congestion + 0.2, 1.0);
    else if (usageCount > 5) congestion = Math.min(congestion + 0.1, 1.0);

    return congestion;
  }

  function computeODMatrix(points) {
    if (!points || points.length < 2) return [];
    const sorted = [...points].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    const flows = {};
    let startIdx = 0;
    for (let i = 1; i < sorted.length; i++) {
      const tPrev = new Date(sorted[i - 1].timestamp).getTime();
      const tCurr = new Date(sorted[i].timestamp).getTime();
      const gapMin = (tCurr - tPrev) / 60000;
      const speed = sorted[i].speed || 0;
      const tripBreak = gapMin > 15 || speed < 0.5;
      if (tripBreak) {
        const origin = sorted[startIdx];
        const dest = sorted[i - 1];
        if (origin && dest) {
          const g = 300;
          const oKey = `${Math.round(origin.lat * g)},${Math.round(origin.lng * g)}`;
          const dKey = `${Math.round(dest.lat * g)},${Math.round(dest.lng * g)}`;
          const key = `${oKey}|${dKey}`;
          if (!flows[key]) flows[key] = { count: 0, origin, dest };
          flows[key].count++;
        }
        startIdx = i;
      }
    }
    const lastOrigin = sorted[startIdx];
    const lastDest = sorted[sorted.length - 1];
    if (lastOrigin && lastDest && startIdx < sorted.length - 1) {
      const g = 300;
      const oKey = `${Math.round(lastOrigin.lat * g)},${Math.round(lastOrigin.lng * g)}`;
      const dKey = `${Math.round(lastDest.lat * g)},${Math.round(lastDest.lng * g)}`;
      const key = `${oKey}|${dKey}`;
      if (!flows[key]) flows[key] = { count: 0, origin: lastOrigin, dest: lastDest };
      flows[key].count++;
    }
    return Object.values(flows).sort((a, b) => b.count - a.count);
  }

  useEffect(() => {
    fetchUserData();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const ids = new Set();
        const labels = {};
        const modeNames = ["Walking", "Train", "Bus", "Bicycle", "Car", "Motorbike", "other"];
        for (const mode of modeNames) {
          try {
            const cgSnap = await getDocs(collectionGroup(db, mode));
            cgSnap.docs.forEach((d) => {
              try {
                const userRef = d.ref.parent.parent; // locations/{userId}
                if (userRef?.id) ids.add(userRef.id);
              } catch {}
            });
          } catch {}
        }
        try {
          const rpSnap = await getDocs(collection(db, "raw_points"));
          rpSnap.docs.forEach((d) => ids.add(d.id));
        } catch {}
        // Try to resolve friendly labels from `users` collection (email/name)
        try {
          const usersSnap = await getDocs(collection(db, "users"));
          usersSnap.docs.forEach((doc) => {
            const data = doc.data();
            labels[doc.id] = data.Name || data.Email || data.name || data.email || doc.id;
            ids.add(doc.id);
          });
        } catch {}
        const list = Array.from(ids)
          .map((id) => ({ id, label: labels[id] || id }))
          .sort((a, b) => a.label.localeCompare(b.label));
        setAvailableUsers(list);
      } catch {}
    })();
  }, []);

  useEffect(() => {
    if (viewMode !== "map") return;
    if (!mapContainerRef.current) return;
    if (!segments.length) return;

    if (!mapRef.current) {
      mapRef.current = new maplibregl.Map({
        container: mapContainerRef.current,
        style: {
          version: 8,
          sources: {
            osm: {
              type: "raster",
              tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
              tileSize: 256,
              attribution: "© OpenStreetMap contributors",
            },
          },
          layers: [{ id: "osm", type: "raster", source: "osm" }],
        },
      });
      mapRef.current.once("load", () => {
        const map = mapRef.current;
        const sourceId = "road-segments";
        const layerId = "road-segments-line";
        const glowLayerId = "road-segments-glow";
        const features = segments.map((s) => ({
          type: "Feature",
          properties: {
            usage_count: s.usage_count,
            avg_speed: s.avg_speed,
            congestion: s.congestion,
          },
          geometry: { type: "LineString", coordinates: s.coordinates },
        }));
        map.addSource(sourceId, { type: "geojson", data: { type: "FeatureCollection", features } });
        // Add a glow layer beneath for better visibility
        map.addLayer({
          id: glowLayerId,
          type: "line",
          source: sourceId,
          paint: {
            "line-width": [
              "interpolate", ["linear"], ["get", "usage_count"],
              1, 4,
              3, 6,
              6, 8
            ],
            "line-color": "#ffffff",
            "line-opacity": 0.35,
            "line-blur": 2
          },
          layout: { "line-cap": "round", "line-join": "round" }
        });
        map.addLayer({
          id: layerId,
          type: "line",
          source: sourceId,
          paint: {
            "line-width": [
              "interpolate", ["linear"], ["get", "usage_count"],
              1, 3,
              2, 4,
              3, 6,
              6, 8
            ],
            "line-color": [
              "interpolate", ["linear"], ["get", "usage_count"],
              1, "#28a745",
              2, "#ff9900",
              3, "#ff6600",
              6, "#dc3545"
            ],
            "line-opacity": 0.85,
          },
          layout: { "line-cap": "round", "line-join": "round" }
        });
        map.addLayer({
          id: "road-segments-arrows",
          type: "symbol",
          source: sourceId,
          layout: {
            "symbol-placement": "line",
            "text-field": "▶",
            "text-size": [
              "interpolate", ["linear"], ["get", "usage_count"],
              1, 10,
              3, 12,
              6, 14
            ],
            "text-allow-overlap": true,
            "text-ignore-placement": true,
            "text-rotation-alignment": "map"
          },
          paint: {
            "text-color": [
              "interpolate", ["linear"], ["get", "usage_count"],
              1, "#28a745",
              2, "#ff9900",
              3, "#ff6600",
              6, "#dc3545"
            ]
          }
        });
        // Interactivity: show popup on hover
        map.on("mousemove", layerId, (e) => {
          map.getCanvas().style.cursor = "pointer";
          const f = e.features && e.features[0];
          if (!f) return;
          if (!popupRef.current) popupRef.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
          popupRef.current
            .setLngLat(e.lngLat)
            .setHTML(
              `<div style="font-size:12px;line-height:1.4">
                 <strong>Segment</strong><br/>
                 Usage: ${f.properties.usage_count}<br/>
                 Avg Speed: ${Math.round(f.properties.avg_speed * 10) / 10} m/s
               </div>`
            )
            .addTo(map);
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
          if (popupRef.current) { popupRef.current.remove(); popupRef.current = null; }
        });
        const b = toBounds(points);
        if (b) map.fitBounds(b, { padding: 40, maxZoom: 17 });
      });
    } else {
      const map = mapRef.current;
      if (!map.isStyleLoaded()) return;
      const sourceId = "road-segments";
      const features = segments.map((s) => ({
        type: "Feature",
        properties: {
          usage_count: s.usage_count,
          avg_speed: s.avg_speed,
          congestion: s.congestion,
        },
        geometry: { type: "LineString", coordinates: s.coordinates },
      }));
      const data = { type: "FeatureCollection", features };
      if (map.getSource(sourceId)) {
        map.getSource(sourceId).setData(data);
      }
      const b = toBounds(points);
      if (b) map.fitBounds(b, { padding: 40, maxZoom: 17 });
    }
  }, [segments, points, viewMode]);

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", fontFamily: 'Arial, sans-serif' }}>
      {/* Header */}
      <div style={{ 
        padding: '15px', 
        background: '#f8f9fa', 
        borderBottom: '1px solid #dee2e6',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center'
      }}>
        <h1 style={{ margin: 0, fontSize: '24px' }}>Travel Analytics Dashboard</h1>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <button 
            onClick={() => setViewMode("map")} 
            style={{ 
              marginRight: '10px', 
              padding: '8px 16px', 
              background: viewMode === "map" ? '#007bff' : '#6c757d',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            Road Segments
          </button>
          <button 
            onClick={() => setViewMode("analytics")} 
            style={{ 
              marginRight: '10px', 
              padding: '8px 16px', 
              background: viewMode === "analytics" ? '#007bff' : '#6c757d',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            Behavior Analytics
          </button>
          <select
            value={selectedUserId}
            onChange={(e) => { setSelectedUserId(e.target.value); fetchUserData(); }}
            style={{ marginLeft: '10px', padding: '8px', borderRadius: '4px', border: '1px solid #ccc' }}
            aria-label="Select user"
          >
            <option value="">All users</option>
            {availableUsers.map(u => (
              <option key={u.id} value={u.id}>{u.label}</option>
            ))}
          </select>
        </div>
        <button 
          onClick={fetchUserData} 
          disabled={loading}
          style={{ 
            padding: '8px 16px', 
            background: loading ? '#6c757d' : '#28a745',
            color: 'white',
            border: 'none',
            borderRadius: '4px',
            cursor: loading ? 'not-allowed' : 'pointer',
            marginLeft: '20px'
          }}
        >
          {loading ? 'Loading...' : 'Refresh Data'}
        </button>
        <button 
          onClick={() => { const flows = computeODMatrix(points); setOdFlows(flows); setShowOD(true); }} 
          style={{ 
            marginLeft: '10px', 
            padding: '8px 16px', 
            background: '#6f42c1', 
            color: 'white', 
            border: 'none', 
            borderRadius: '4px', 
            cursor: 'pointer' 
          }}
        >
          OD Matrix
        </button>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        {error && (
          <div style={{ 
            background: '#f8d7da', 
            color: '#721c24', 
            padding: '15px', 
            border: '1px solid #f5c6cb',
            borderRadius: '4px',
            margin: '20px'
          }}>
            {error}
          </div>
        )}

        {viewMode === "map" && (
          <div style={{ height: '100%', position: 'relative' }}>
            {segments.length === 0 && !loading && !error && (
              <div style={{ 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center', 
                height: '100%',
                fontSize: '18px',
                color: '#666'
              }}>
                No road segment data available. Click "Refresh Data" to load.
              </div>
            )}
            
            {segments.length > 0 && (
              <div ref={mapContainerRef} style={{ height: "100%", width: "100%" }} />
            )}
            
            {/* Legend */}
            <div style={{ 
              position: 'absolute', 
              bottom: '20px', 
              left: '20px', 
              background: 'rgba(255,255,255,0.9)',
              padding: '15px',
              borderRadius: '8px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
              fontSize: '14px'
            }}>
              <h4 style={{ margin: '0 0 10px 0' }}>Road Segments</h4>
              <div style={{ marginBottom: '8px' }}><strong>Usage Frequency:</strong></div>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: '5px' }}>
                <div style={{ width: '20px', height: '4px', background: 'red', marginRight: '8px' }}></div>
                High (≥3 times)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: '5px' }}>
                <div style={{ width: '20px', height: '4px', background: 'orange', marginRight: '8px' }}></div>
                Moderate (≥2 times)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
                <div style={{ width: '20px', height: '4px', background: 'green', marginRight: '8px' }}></div>
                Low (&lt;2 times)
              </div>
              <div style={{ marginBottom: '8px' }}><strong>Line Thickness:</strong></div>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: '3px' }}>
                <div style={{ width: '20px', height: '3px', background: '#333', marginRight: '8px' }}></div>
                Low usage
              </div>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: '3px' }}>
                <div style={{ width: '20px', height: '4px', background: '#333', marginRight: '8px' }}></div>
                Medium usage
              </div>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <div style={{ width: '20px', height: '6px', background: '#333', marginRight: '8px' }}></div>
                High usage
              </div>
            </div>
            {showOD && odFlows.length > 0 && (
              <div style={{ position: 'absolute', right: '20px', top: '20px', background: 'rgba(255,255,255,0.95)', padding: '12px', borderRadius: '8px', boxShadow: '0 2px 8px rgba(0,0,0,0.2)', width: '320px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ margin: 0 }}>OD Matrix (Top Flows)</h4>
                  <button onClick={() => setShowOD(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '18px' }}>×</button>
                </div>
                <div style={{ marginTop: '10px', maxHeight: '240px', overflowY: 'auto', fontSize: '13px' }}>
                  {odFlows.slice(0, 10).map((f, idx) => (
                    <div key={idx} style={{ padding: '6px 0', borderBottom: '1px solid #eee' }}>
                      <div><strong>Origin:</strong> {f.origin.lat.toFixed(5)}, {f.origin.lng.toFixed(5)}</div>
                      <div><strong>Destination:</strong> {f.dest.lat.toFixed(5)}, {f.dest.lng.toFixed(5)}</div>
                      <div><strong>Count:</strong> {f.count}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {viewMode === "analytics" && (
          <div style={{ height: '100%', overflowY: 'auto' }}>
            {points.length === 0 && !loading && !error && (
              <div style={{ textAlign: 'center', padding: '40px', fontSize: '18px', color: '#666' }}>
                No trip data available. Click "Refresh Data" to load.
              </div>
            )}
            {points.length > 0 && (
              <SimpleAnalytics points={points} segments={segments} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}