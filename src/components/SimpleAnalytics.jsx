import { useState, useEffect } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from "recharts";

export default function SimpleAnalytics({ points, segments }) {
  const [analytics, setAnalytics] = useState({
    avgTripLength: 0,
    avgTripDuration: 0,
    stopDuration: 0,
    timeOfDayPatterns: [],
    frequentPaths: [],
    mobilityScore: 0,
    modeDistribution: [],
    totalTrips: 0
  });

  useEffect(() => {
    if (!points || !points.length) return;
    calculateAnalytics();
  }, [points]);

  const calculateAnalytics = () => {
    if (!points || points.length < 2) {
      setAnalytics({
        avgTripLength: 0,
        avgTripDuration: 0,
        stopDuration: 0,
        timeOfDayPatterns: [],
        frequentPaths: [],
        mobilityScore: 0,
        modeDistribution: [],
        totalTrips: 0
      });
      return;
    }

    let totalDistance = 0;
    let totalDuration = 0;
    let stopCount = 0;
    let totalStopDuration = 0;
    const hourlyTrips = Array(24).fill(0);
    const modeCounts = {};

    // Calculate total distance
    for (let i = 1; i < points.length; i++) {
      const dist = haversineDistance(
        points[i-1].lat, points[i-1].lng,
        points[i].lat, points[i].lng
      );
      totalDistance += dist;
    }

    // Calculate duration (assume 1 minute between points if no timestamp)
    const startTime = new Date(points[0].timestamp || Date.now());
    const endTime = new Date(points[points.length - 1].timestamp || Date.now() + (points.length - 1) * 60000);
    totalDuration = (endTime - startTime) / 1000 / 60; // minutes

    // Mode distribution
    points.forEach(point => {
      const mode = point.mode || "unknown";
      modeCounts[mode] = (modeCounts[mode] || 0) + 1;
    });

    // Time of day patterns
    points.forEach(point => {
      if (point.timestamp) {
        const hour = new Date(point.timestamp).getHours();
        hourlyTrips[hour]++;
      }
    });

    // Identify stops (speed < 1 m/s or no movement)
    let stopStart = null;
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      const speed = point.speed || 0;
      
      if (speed < 1) {
        if (!stopStart) stopStart = new Date(point.timestamp || Date.now());
      } else if (stopStart) {
        const stopDuration = (new Date(point.timestamp || Date.now()) - stopStart) / 1000;
        if (stopDuration > 30) {
          stopCount++;
          totalStopDuration += stopDuration;
        }
        stopStart = null;
      }
    }

    // Calculate mobility score (0-100)
    const avgDailyTrips = 1; // Single trip analysis
    const avgTripDistance = totalDistance;
    const tripVariety = Object.keys(modeCounts).length;
    
    let mobilityScore = 0;
    mobilityScore += Math.min(avgDailyTrips * 10, 30);
    mobilityScore += Math.min(avgTripDistance * 2, 30);
    mobilityScore += Math.min(tripVariety * 20, 40);

    // Time of day patterns
    const timePatterns = hourlyTrips.map((count, hour) => ({
      hour: `${hour}:00`,
      trips: count
    }));

    // Mode distribution
    const modeDistribution = Object.entries(modeCounts)
      .map(([mode, count]) => ({ mode, count }))
      .sort((a, b) => b.count - a.count);

    setAnalytics({
      avgTripLength: Math.round(totalDistance * 100) / 100,
      avgTripDuration: Math.round(totalDuration),
      stopDuration: Math.round(totalStopDuration / stopCount) || 0,
      timeOfDayPatterns: timePatterns,
      frequentPaths: [], // Simplified - not calculating paths
      mobilityScore: Math.round(mobilityScore),
      modeDistribution: modeDistribution,
      totalTrips: 1
    });
  };

  const haversineDistance = (lat1, lon1, lat2, lon2) => {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  };

  const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884D8'];
  const modeTotal = analytics.modeDistribution.reduce((sum, d) => sum + d.count, 0);

  return (
    <div style={{ padding: "20px", background: "#f8f9fa", minHeight: "100%" }}>
      <h2 style={{ marginBottom: "20px", color: "#333" }}>Travel Behavior Analytics</h2>
      
      {/* Key Metrics */}
      <div style={{ 
        display: "grid", 
        gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", 
        gap: "20px", 
        marginBottom: "30px" 
      }}>
        <div style={{ 
          background: "white", 
          padding: "20px", 
          borderRadius: "8px", 
          boxShadow: "0 2px 4px rgba(0,0,0,0.1)" 
        }}>
          <h4 style={{ margin: "0 0 10px 0", color: "#666" }}>Average Trip Length</h4>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#007bff" }}>
            {analytics.avgTripLength} km
          </div>
        </div>
        
        <div style={{ 
          background: "white", 
          padding: "20px", 
          borderRadius: "8px", 
          boxShadow: "0 2px 4px rgba(0,0,0,0.1)" 
        }}>
          <h4 style={{ margin: "0 0 10px 0", color: "#666" }}>Average Trip Duration</h4>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#28a745" }}>
            {analytics.avgTripDuration} minutes
          </div>
        </div>
        
        <div style={{ 
          background: "white", 
          padding: "20px", 
          borderRadius: "8px", 
          boxShadow: "0 2px 4px rgba(0,0,0,0.1)" 
        }}>
          <h4 style={{ margin: "0 0 10px 0", color: "#666" }}>Stop Duration</h4>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#ffc107" }}>
            {analytics.stopDuration} seconds
          </div>
        </div>
        
        <div style={{ 
          background: "white", 
          padding: "20px", 
          borderRadius: "8px", 
          boxShadow: "0 2px 4px rgba(0,0,0,0.1)" 
        }}>
          <h4 style={{ margin: "0 0 10px 0", color: "#666" }}>Mobility Score</h4>
          <div style={{ 
            fontSize: "24px", 
            fontWeight: "bold", 
            color: analytics.mobilityScore > 70 ? "#28a745" : analytics.mobilityScore > 40 ? "#ffc107" : "#dc3545" 
          }}>
            {analytics.mobilityScore}/100
          </div>
        </div>
      </div>

      {/* Charts */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px", marginBottom: "20px" }}>
        {/* Time of Day Patterns */}
        <div style={{ 
          background: "white", 
          padding: "20px", 
          borderRadius: "8px", 
          boxShadow: "0 2px 4px rgba(0,0,0,0.1)" 
        }}>
          <h4 style={{ margin: "0 0 15px 0", color: "#333" }}>Time-of-Day Travel Patterns</h4>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={analytics.timeOfDayPatterns}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="hour" />
              <YAxis />
              <Tooltip />
              <Bar dataKey="trips" fill="#007bff" />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Mode Distribution */}
        <div style={{ 
          background: "white", 
          padding: "20px", 
          borderRadius: "8px", 
          boxShadow: "0 2px 4px rgba(0,0,0,0.1)" 
        }}>
          <h4 style={{ margin: "0 0 15px 0", color: "#333" }}>Transportation Mode Distribution</h4>
          {analytics.modeDistribution.length > 0 ? (
            <ResponsiveContainer width="100%" height={160}>
              <PieChart>
                <Pie
                  data={analytics.modeDistribution}
                  cx="50%"
                  cy="50%"
                  outerRadius={60}
                  nameKey="mode"
                  fill="#8884d8"
                  dataKey="count"
                  label={false}
                  stroke="#fff"
                  strokeWidth={1}
                >
                  {analytics.modeDistribution.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend 
                  wrapperStyle={{ fontSize: 11 }} 
                  iconType="circle" 
                  iconSize={8}
                  formatter={(value, entry) => {
                    const pct = modeTotal ? Math.round((entry?.payload?.count / modeTotal) * 100) : 0;
                    return `${value} (${pct}%)`;
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div style={{ textAlign: "center", color: "#666", padding: "40px" }}>
              No mode data available
            </div>
          )}
        </div>
      </div>
    </div>
  );
}