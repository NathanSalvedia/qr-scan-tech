import { OfflineCacheBanner } from "@/components/offline-cache-banner";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router, useFocusEffect, useNavigation } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { boxService } from "@/services/boxes";
import { settingsService } from "@/services/settings";
import {
  calculateDistanceInMeters,
  evaluateProximity,
  getCurrentLocationAsync,
  openGoogleMapsNavigation,
} from "@/utils/geo";

export interface UserMapPin {
  id: string;
  code: string;
  category: "MAIN_BOX" | "SUB_BOX";
  status: "ACTIVE" | "NEEDS_TAG" | "ISSUE";
  siteName: string;
  address: string;
  parentCode?: string | null;
  equipmentItems: string[];
  clientsCount: number;
  latitude: number;
  longitude: number;
  zone: string;
  tier: string;
  portsUsed: number;
  totalPorts: number;
  opticalLoss: string;
  circuitBreaker: string;
  voltage: string;
  temperature: string;
  lastScannedBy?: string | null;
  lastScannedAt?: string | null;
  latestIssue?: {
    notes: string;
    reportedBy?: string;
    reportedAt?: string;
  } | null;
}

type FilterType = "ALL" | "ACTIVE" | "NEEDS_TAG" | "ISSUE";

export default function UserMapScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [boxes, setBoxes] = useState<UserMapPin[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineCache, setIsOfflineCache] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [mapReadyTick, setMapReadyTick] = useState(0);
  const [mapLoadError, setMapLoadError] = useState(false);
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const mapNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingFlyToRef = useRef(false);
  const isMountedRef = useRef(true);

  const [activeFilter, setActiveFilter] = useState<FilterType>("ALL");
  const [mapMode, setMapMode] = useState<"STREET_PINS" | "SATELLITE">(
    "STREET_PINS",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedPin, setSelectedPin] = useState<UserMapPin | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [userCoords, setUserCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);

  // Fullscreen map state (hides bottom tab bar while active)
  const [isFullscreen, setIsFullscreen] = useState(false);

  const webViewRef = useRef<WebView | null>(null);
  const iframeRef = useRef<any>(null);
  const hasInitialFitRef = useRef(false);
  const prevFilterKeyRef = useRef<string>("");
  const isWeb = Platform.OS === "web";

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (mapNoticeTimerRef.current) {
        clearTimeout(mapNoticeTimerRef.current);
      }
    };
  }, []);

  const showMapNotice = useCallback((msg: string) => {
    if (mapNoticeTimerRef.current) {
      clearTimeout(mapNoticeTimerRef.current);
    }
    setMapNotice(msg);
    mapNoticeTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) setMapNotice(null);
      mapNoticeTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    navigation.setOptions({
      tabBarStyle: isFullscreen ? { display: "none" } : undefined,
    });
    return () => {
      navigation.setOptions({ tabBarStyle: undefined });
    };
  }, [navigation, isFullscreen]);

  const postMessageToMap = useCallback(
    (payload: Record<string, any>) => {
      if (isWeb) {
        iframeRef.current?.contentWindow?.postMessage(payload, "*");
      } else {
        webViewRef.current?.postMessage(JSON.stringify(payload));
      }
    },
    [isWeb],
  );

  // Notify WebView of fullscreen layout changes cleanly (never inside a state updater)
  useEffect(() => {
    if (mapReadyTick === 0) return;
    postMessageToMap({
      type: "SET_FULLSCREEN",
      isFullscreen,
      topInset: Math.max(Math.round(insets.top || 0), 16) + 6,
    });
  }, [isFullscreen, insets.top, mapReadyTick, postMessageToMap]);

  // Android hardware back exits fullscreen map before leaving screen
  useEffect(() => {
    if (!isFullscreen || Platform.OS === "web") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setIsFullscreen(false);
      return true;
    });
    return () => sub.remove();
  }, [isFullscreen]);

  // Refresh technician GPS coordinates and optionally center map on them
  const refreshUserLocation = useCallback(
    async (flyTo = false) => {
      try {
        if (flyTo) setIsLocating(true);
        const coords = await getCurrentLocationAsync(flyTo ? 5500 : 4000);
        if (!isMountedRef.current) return;
        if (coords) {
          pendingFlyToRef.current = flyTo;
          setUserCoords({
            latitude: coords.latitude,
            longitude: coords.longitude,
          });
        } else if (flyTo) {
          showMapNotice(
            "Unable to acquire GPS fix. Check Location Services and permissions.",
          );
        }
      } finally {
        if (flyTo && isMountedRef.current) setIsLocating(false);
      }
    },
    [showMapNotice],
  );

  // Compute live proximity to selected box
  const selectedPinProximity = useMemo(() => {
    if (
      !selectedPin ||
      !userCoords ||
      selectedPin.latitude === undefined ||
      selectedPin.longitude === undefined
    ) {
      return null;
    }
    const dist = calculateDistanceInMeters(
      userCoords.latitude,
      userCoords.longitude,
      Number(selectedPin.latitude),
      Number(selectedPin.longitude),
    );
    if (!Number.isFinite(dist)) return null;
    return evaluateProximity(dist);
  }, [selectedPin, userCoords]);

  const toggleFullscreen = () => {
    setIsFullscreen((prev) => !prev);
  };

  const handleOpenSelectedPinDetails = useCallback(() => {
    if (!selectedPin) return;
    setShowDetailModal(false);
    router.push({
      pathname: "/user/box-details",
      params: {
        code: selectedPin.code,
        id: selectedPin.id,
        ...(selectedPinProximity?.distanceMeters !== null &&
        selectedPinProximity?.distanceMeters !== undefined
          ? {
              distanceMeters: String(selectedPinProximity.distanceMeters),
              locationVerified: String(selectedPinProximity.isVerified),
              proximityStatus: selectedPinProximity.status,
            }
          : {}),
      },
    });
  }, [selectedPin, selectedPinProximity]);

  const mapRawBoxToPin = useCallback((b: any): UserMapPin | null => {
    const parsedLat = Number(b.latitude);
    const rawLng = Number(b.longitude);
    const parsedLng = rawLng >= 20 && rawLng <= 35 ? rawLng + 100 : rawLng;
    if (
      !Number.isFinite(parsedLat) ||
      !Number.isFinite(parsedLng) ||
      (parsedLat === 0 && parsedLng === 0)
    ) {
      return null;
    }

    return {
      id: String(b.id),
      code: String(b.code || "BOX"),
      category: b.category === "MAIN_BOX" ? "MAIN_BOX" : "SUB_BOX",
      status:
        b.status === "ACTIVE" ||
        b.status === "NEEDS_TAG" ||
        b.status === "ISSUE"
          ? b.status
          : "ACTIVE",
      siteName: String(b.siteName || "Distribution Site"),
      address: String(b.address || "Iligan City"),
      parentCode: b.parentCode || null,
      equipmentItems: Array.isArray(b.equipmentItems)
        ? b.equipmentItems
        : Array.isArray(b.equipment)
        ? b.equipment.map((e: any) =>
            typeof e === "string" ? e : e.name || "Equipment",
          )
        : ["Optical Splitter", "Terminal Block"],
      clientsCount: Number(b.clientsCount ?? b.clients?.length ?? 0),
      latitude: parsedLat,
      longitude: parsedLng,
      zone: String(b.zone || "Poblacion"),
      tier: String(
        b.tier ||
          (b.category === "MAIN_BOX"
            ? "Tier 1 · Main Feeder"
            : "Tier 2 · Sub-Distribution"),
      ),
      portsUsed: Number(b.portsUsed ?? b.activePorts ?? 0),
      totalPorts: Number(b.totalPorts ?? 24),
      opticalLoss: b.opticalLoss ? String(b.opticalLoss) : "N/A",
      circuitBreaker: b.circuitBreaker ? String(b.circuitBreaker) : "N/A",
      voltage: b.voltage ? String(b.voltage) : "N/A",
      temperature: b.temperature ? String(b.temperature) : "N/A",
      lastScannedBy: b.lastScannedBy ? String(b.lastScannedBy) : "Unverified",
      lastScannedAt: b.lastScannedAt
        ? String(b.lastScannedAt)
        : "Pending Field Audit",
      latestIssue: b.latestIssue || null,
    };
  }, []);

  const fetchMapBoxes = useCallback(async () => {
    const toPins = (raw: any[]): UserMapPin[] =>
      raw.map(mapRawBoxToPin).filter((pin): pin is UserMapPin => pin !== null);

    try {
      const res = await boxService.getAll();
      if (res.success && Array.isArray(res.boxes)) {
        settingsService.saveOfflineBoxes(res.boxes).catch(() => {});
        const mapped = toPins(res.boxes);
        return { boxes: mapped, error: null, isOffline: false, syncTime: null };
      }

      const [cached, syncTs] = await Promise.all([
        settingsService.getOfflineBoxes(),
        settingsService.getLastSyncTimestamp(),
      ]);
      if (cached.length > 0) {
        return {
          boxes: toPins(cached),
          error: null,
          isOffline: true,
          syncTime: settingsService.formatLastSyncTime(syncTs),
        };
      }
      return {
        boxes: [],
        error: res.message || "Failed to load map nodes",
        isOffline: Boolean(res.isNetworkError),
        syncTime: settingsService.formatLastSyncTime(syncTs),
      };
    } catch (err: any) {
      const [cached, syncTs] = await Promise.all([
        settingsService.getOfflineBoxes(),
        settingsService.getLastSyncTimestamp(),
      ]);
      if (cached.length > 0) {
        return {
          boxes: toPins(cached),
          error: null,
          isOffline: true,
          syncTime: settingsService.formatLastSyncTime(syncTs),
        };
      }
      return {
        boxes: [],
        error: err.message || "Network error loading map nodes",
        isOffline: true,
        syncTime: settingsService.formatLastSyncTime(syncTs),
      };
    }
  }, [mapRawBoxToPin]);

  const reloadMapData = useCallback(
    async (isManualRetry = false) => {
      if (isManualRetry) {
        setRefreshing(true);
        setMapLoadError(false);
      }
      try {
        const {
          boxes: fetched,
          error: fetchErr,
          isOffline,
          syncTime,
        } = await fetchMapBoxes();
        setBoxes(fetched);
        setError(fetchErr);
        if (!fetchErr) {
          setMapLoadError(false);
        }
        setIsOfflineCache(isOffline);
        setLastSyncTime(syncTime);
        setSelectedPin((prev) =>
          prev ? fetched.find((b) => b.id === prev.id) || prev : null,
        );
      } finally {
        setLoading(false);
        if (isManualRetry) setRefreshing(false);
      }
    },
    [fetchMapBoxes],
  );

  // Refresh boxes & live GPS coordinates every time the Map comes into focus
  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      (async () => {
        if (!isCurrent) return;
        await reloadMapData(false);
        if (!isCurrent) return;
        refreshUserLocation(false);
      })();
      return () => {
        isCurrent = false;
      };
    }, [reloadMapData, refreshUserLocation]),
  );

  const filteredPins = useMemo(() => {
    const query = debouncedSearch.toLowerCase().trim();
    return boxes.filter((pin) => {
      const matchesFilter = activeFilter === "ALL" || pin.status === activeFilter;
      const matchesSearch =
        query === "" ||
        pin.code.toLowerCase().includes(query) ||
        pin.siteName.toLowerCase().includes(query) ||
        pin.address.toLowerCase().includes(query) ||
        pin.zone.toLowerCase().includes(query);
      return matchesFilter && matchesSearch;
    });
  }, [boxes, activeFilter, debouncedSearch]);

  const activeCount = useMemo(
    () => boxes.filter((b) => b.status === "ACTIVE").length,
    [boxes],
  );
  const needsTagCount = useMemo(
    () => boxes.filter((b) => b.status === "NEEDS_TAG").length,
    [boxes],
  );
  const issueCount = useMemo(
    () => boxes.filter((b) => b.status === "ISSUE").length,
    [boxes],
  );

  // Push filtered pins to the mounted Leaflet map via postMessage without reloading the WebView
  useEffect(() => {
    if (mapReadyTick === 0) return;

    const filterKey = `${activeFilter}::${debouncedSearch.trim().toLowerCase()}`;
    const filterChanged = prevFilterKeyRef.current !== filterKey;
    const shouldFit =
      (!hasInitialFitRef.current && filteredPins.length > 0) ||
      (filterChanged && hasInitialFitRef.current);

    if (filteredPins.length > 0) {
      hasInitialFitRef.current = true;
    }
    prevFilterKeyRef.current = filterKey;

    postMessageToMap({
      type: "SET_PINS",
      pins: filteredPins,
      fitBounds: shouldFit,
    });
  }, [mapReadyTick, filteredPins, activeFilter, debouncedSearch, postMessageToMap]);

  // Push user GPS position into Leaflet whenever map becomes ready or coords refresh
  useEffect(() => {
    if (mapReadyTick === 0 || !userCoords) return;
    const shouldFly = pendingFlyToRef.current;
    pendingFlyToRef.current = false;
    postMessageToMap({
      type: "SET_USER_LOCATION",
      latitude: userCoords.latitude,
      longitude: userCoords.longitude,
      flyTo: shouldFly,
    });
  }, [mapReadyTick, userCoords, postMessageToMap]);

  // Listen for pin clicks, layer changes, and MAP_READY from Web iframe
  useEffect(() => {
    if (isWeb && typeof window !== "undefined") {
      const handleMessage = (event: MessageEvent) => {
        if (event.data?.type === "MAP_READY") {
          setMapLoadError(false);
          setMapReadyTick((t) => t + 1);
        } else if (event.data?.type === "SELECT_PIN") {
          const found = boxes.find((p) => p.id === event.data.pinId);
          if (found) {
            setSelectedPin(found);
          }
        } else if (event.data?.type === "LAYER_CHANGED") {
          setMapMode(event.data.mode);
        }
      };
      window.addEventListener("message", handleMessage);
      return () => window.removeEventListener("message", handleMessage);
    }
  }, [isWeb, boxes]);

  // Handle messages from native WebView
  const handleNativeMessage = (event: { nativeEvent: { data: string } }) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data?.type === "MAP_READY") {
        setMapLoadError(false);
        setMapReadyTick((t) => t + 1);
      } else if (data?.type === "SELECT_PIN") {
        const found = boxes.find((p) => p.id === data.pinId);
        if (found) {
          setSelectedPin(found);
        }
      } else if (data?.type === "LAYER_CHANGED") {
        setMapMode(data.mode);
      }
    } catch {
      // Ignore parse errors
    }
  };

  const getStatusColor = (status: UserMapPin["status"]) => {
    switch (status) {
      case "ACTIVE":
        return {
          bg: "bg-[#4d6029]",
          lightBg: "bg-emerald-50",
          border: "border-emerald-200",
          text: "text-[#4d6029]",
          badgeText: "text-white",
          label: "Tagged & Active",
          hex: "#4d6029",
        };
      case "NEEDS_TAG":
        return {
          bg: "bg-[#d97706]",
          lightBg: "bg-amber-50",
          border: "border-amber-200",
          text: "text-amber-700",
          badgeText: "text-white",
          label: "Needs QR Tag",
          hex: "#d97706",
        };
      case "ISSUE":
        return {
          bg: "bg-[#dc2626]",
          lightBg: "bg-rose-50",
          border: "border-rose-200",
          text: "text-rose-700",
          badgeText: "text-white",
          label: "Degraded / Alarm",
          hex: "#dc2626",
        };
    }
  };

  // Memoized Leaflet HTML — mounts once; pins, GPS, mode & fullscreen update via postMessage
  const initialMapHtml = useMemo(() => {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
        <meta name="referrer" content="no-referrer" />
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body, html, #map { width: 100%; height: 100%; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #0f172a; }
          
          .custom-pin-container {
            background: transparent !important;
            border: none !important;
          }
          
          /* Field-ready calibrated pin badge: anchored at exact bottom tip (60px, 56px) */
          .custom-pin-badge {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: flex-end;
            width: 120px;
            height: 56px;
            cursor: pointer;
            transform-origin: 50% 100%;
            transition: transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1), filter 0.18s ease;
            filter: drop-shadow(0 3px 6px rgba(0,0,0,0.35));
          }
          .custom-pin-badge:hover, .custom-pin-badge.selected {
            transform: scale(1.12);
            filter: drop-shadow(0 8px 16px rgba(0,0,0,0.5));
            z-index: 1000 !important;
          }
          
          .pin-pill {
            padding: 3px 9px;
            border-radius: 9999px;
            font-weight: 700;
            font-size: 11px;
            color: #ffffff;
            box-shadow: 0 4px 10px rgba(0,0,0,0.25);
            border: 2px solid #ffffff;
            display: flex;
            align-items: center;
            gap: 5px;
            white-space: nowrap;
          }
          .pin-pill.active { background-color: #4d6029; }
          .pin-pill.needs-tag { background-color: #d97706; }
          .pin-pill.issue { background-color: #dc2626; }
          
          .pin-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #ffffff;
            box-shadow: 0 0 4px rgba(255,255,255,0.8);
          }
          
          .pin-sublabel {
            background: rgba(255, 255, 255, 0.96);
            color: #0f172a;
            font-size: 9.5px;
            font-weight: 700;
            padding: 2px 6px;
            border-radius: 5px;
            margin-top: 2px;
            border: 1px solid rgba(0,0,0,0.15);
            box-shadow: 0 2px 6px rgba(0,0,0,0.18);
            white-space: nowrap;
            max-width: 120px;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          
          /* Downward pointer needle pointing directly at GPS coordinate */
          .pin-needle {
            width: 0;
            height: 0;
            border-left: 6px solid transparent;
            border-right: 6px solid transparent;
            border-top: 7px solid #4d6029;
            margin-top: -1px;
            z-index: 2;
          }
          .pin-needle.active { border-top-color: #4d6029; }
          .pin-needle.needs-tag { border-top-color: #d97706; }
          .pin-needle.issue { border-top-color: #dc2626; }
          
          /* Ground contact target dot placed at exact coordinate */
          .pin-ground-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #0f172a;
            border: 1.5px solid #ffffff;
            box-shadow: 0 0 0 2px rgba(77, 96, 41, 0.6);
            margin-top: -1px;
            z-index: 3;
          }
          .pin-ground-dot.needs-tag { box-shadow: 0 0 0 2px rgba(217, 119, 6, 0.6); }
          .pin-ground-dot.issue { box-shadow: 0 0 0 2px rgba(220, 38, 38, 0.6); }

          /* Live Technician GPS Blue Dot */
          .user-gps-marker {
            background: transparent !important;
            border: none !important;
          }
          .user-gps-wrap {
            position: relative;
            width: 28px;
            height: 28px;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .user-gps-pulse {
            position: absolute;
            width: 28px;
            height: 28px;
            border-radius: 50%;
            background: rgba(37, 99, 235, 0.25);
            animation: gpsPulse 2s ease-out infinite;
          }
          .user-gps-dot {
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: #2563eb;
            border: 2.5px solid #ffffff;
            box-shadow: 0 2px 8px rgba(37, 99, 235, 0.6);
            z-index: 2;
          }
          @keyframes gpsPulse {
            0% { transform: scale(0.7); opacity: 0.85; }
            70% { transform: scale(1.45); opacity: 0; }
            100% { transform: scale(1.45); opacity: 0; }
          }
          
          /* Hide default Leaflet Zoom (+/-) */
          .leaflet-control-zoom {
            display: none !important;
          }

          /* Top control positioning */
          .leaflet-top {
            top: 12px !important;
            right: 12px !important;
            transition: top 0.2s ease;
          }
          body.fullscreen-mode .leaflet-top {
            top: var(--fullscreen-top, 22px) !important;
            right: 12px !important;
          }

          .leaflet-control-layers {
            border-radius: 12px !important;
            border: 1px solid rgba(0, 0, 0, 0.08) !important;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16) !important;
            background: #ffffff !important;
            transition: all 0.2s ease;
          }

          .leaflet-control-layers-toggle {
            width: 40px !important;
            height: 40px !important;
            background-size: 22px 22px !important;
            background-position: center !important;
            border-radius: 12px !important;
          }

          .leaflet-control-layers-expanded {
            padding: 8px 12px !important;
            min-width: 144px !important;
            border-radius: 12px !important;
            background: #ffffff !important;
          }

          .leaflet-control-layers-base {
            display: flex !important;
            flex-direction: column !important;
            gap: 4px !important;
          }

          .leaflet-control-layers-base label {
            display: flex !important;
            align-items: center !important;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif !important;
            font-size: 13px !important;
            font-weight: 500 !important;
            color: #1e293b !important;
            cursor: pointer !important;
            margin: 0 !important;
            padding: 3px 2px !important;
          }

          .leaflet-control-layers-base label > div {
            display: flex !important;
            align-items: center !important;
          }

          .leaflet-control-layers-selector {
            margin: 0 8px 0 0 !important;
            accent-color: #2563eb !important;
            cursor: pointer !important;
            width: 16px !important;
            height: 16px !important;
          }
        </style>
      </head>
      <body>
        <div id="map"></div>
        <script>
          function postToHost(payload) {
            if (window.parent && window.parent.postMessage) {
              window.parent.postMessage(payload, '*');
            }
            if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
              window.ReactNativeWebView.postMessage(JSON.stringify(payload));
            }
          }

          function escapeHtml(str) {
            return String(str == null ? '' : str)
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
              .replace(/'/g, '&#39;');
          }

          var map = L.map('map', {
            center: [8.2276, 124.2385],
            zoom: 15,
            zoomControl: false
          });

          var googleStreet = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
            maxZoom: 21,
            attribution: 'Map data &copy; Google'
          }).addTo(map);

          var googleHybrid = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
            maxZoom: 21,
            attribution: 'Imagery &copy; Google'
          });

          var baseLayers = {
            "Google Streets": googleStreet,
            "Google Satellite": googleHybrid
          };

          var layerControl = L.control.layers(baseLayers, null, {
            position: 'topright',
            collapsed: true
          }).addTo(map);

          map.on('baselayerchange', function(e) {
            var mode = e.name === 'Google Satellite' ? 'SATELLITE' : 'STREET_PINS';
            postToHost({ type: 'LAYER_CHANGED', mode: mode });
          });

          var layersContainer = layerControl.getContainer();
          var toggleBtn = layersContainer ? layersContainer.querySelector('.leaflet-control-layers-toggle') : null;
          if (toggleBtn) {
            L.DomEvent.on(toggleBtn, 'click', function(e) {
              L.DomEvent.stop(e);
              if (layersContainer.classList.contains('leaflet-control-layers-expanded')) {
                layerControl.collapse();
              } else {
                layerControl.expand();
              }
            });
          }
          map.on('click', function() {
            layerControl.collapse();
          });

          function setMapLayer(mode) {
            if (mode === 'SATELLITE') {
              if (map.hasLayer(googleStreet)) map.removeLayer(googleStreet);
              if (!map.hasLayer(googleHybrid)) googleHybrid.addTo(map);
            } else {
              if (map.hasLayer(googleHybrid)) map.removeLayer(googleHybrid);
              if (!map.hasLayer(googleStreet)) googleStreet.addTo(map);
            }
          }

          var userLocationMarker = null;

          function setUserLocation(lat, lng, shouldFly) {
            if (lat === undefined || lng === undefined || lat === null || lng === null) return;
            var latNum = Number(lat);
            var lngNum = Number(lng);
            if (isNaN(latNum) || isNaN(lngNum)) return;

            if (!userLocationMarker) {
              var userIcon = L.divIcon({
                className: 'user-gps-marker',
                html: '<div class="user-gps-wrap"><div class="user-gps-pulse"></div><div class="user-gps-dot"></div></div>',
                iconSize: [28, 28],
                iconAnchor: [14, 14]
              });
              userLocationMarker = L.marker([latNum, lngNum], {
                icon: userIcon,
                zIndexOffset: 900,
                interactive: false
              }).addTo(map);
            } else {
              userLocationMarker.setLatLng([latNum, lngNum]);
            }

            if (shouldFly) {
              map.flyTo([latNum, lngNum], Math.max(map.getZoom(), 17), { duration: 0.65 });
            }
          }

          var markerGroup = L.featureGroup().addTo(map);

          function updatePins(newPins, shouldFit) {
            markerGroup.clearLayers();
            if (!Array.isArray(newPins) || newPins.length === 0) return;

            newPins.forEach(function(pin) {
              var lat = Number(pin.latitude);
              var lng = Number(pin.longitude);
              if (isNaN(lat) || isNaN(lng)) return;

              var statusClass = pin.status === 'ACTIVE' ? 'active' : (pin.status === 'NEEDS_TAG' ? 'needs-tag' : 'issue');
              var rawName = pin.siteName ? String(pin.siteName).split('-')[0].split('/')[0].trim() : pin.code;
              var safeCode = escapeHtml(pin.code);
              var safeName = escapeHtml(rawName);
              var safeId = escapeHtml(pin.id);

              var icon = L.divIcon({
                className: 'custom-pin-container',
                html: '<div class="custom-pin-badge" id="badge-' + safeId + '">' +
                        '<div class="pin-pill ' + statusClass + '">' +
                          '<span class="pin-dot"></span>' +
                          '<span>' + safeCode + '</span>' +
                        '</div>' +
                        '<div class="pin-sublabel">' + safeName + '</div>' +
                        '<div class="pin-needle ' + statusClass + '"></div>' +
                        '<div class="pin-ground-dot ' + statusClass + '"></div>' +
                      '</div>',
                iconSize: [120, 56],
                iconAnchor: [60, 56]
              });

              var marker = L.marker([lat, lng], { icon: icon });
              marker.on('click', function() {
                map.flyTo([lat, lng], Math.max(map.getZoom(), 17), { duration: 0.6 });
                postToHost({ type: 'SELECT_PIN', pinId: pin.id });
              });
              markerGroup.addLayer(marker);
            });

            if (shouldFit && markerGroup.getLayers().length > 0) {
              map.fitBounds(markerGroup.getBounds().pad(0.18), { maxZoom: 17 });
            }
          }

          function handleHostMessage(event) {
            var data = event.data;
            if (typeof data === 'string') {
              try { data = JSON.parse(data); } catch(e) {}
            }
            if (!data || !data.type) return;

            if (data.type === 'SET_PINS') {
              updatePins(data.pins || [], Boolean(data.fitBounds));
            } else if (data.type === 'SET_MAP_MODE') {
              setMapLayer(data.mode);
            } else if (data.type === 'SET_USER_LOCATION') {
              setUserLocation(data.latitude, data.longitude, Boolean(data.flyTo));
            } else if (data.type === 'SET_FULLSCREEN') {
              if (typeof data.topInset === 'number') {
                document.documentElement.style.setProperty('--fullscreen-top', data.topInset + 'px');
              }
              if (data.isFullscreen) {
                document.body.classList.add('fullscreen-mode');
              } else {
                document.body.classList.remove('fullscreen-mode');
              }
              setTimeout(function() {
                map.invalidateSize();
              }, 150);
            }
          }

          window.addEventListener('message', handleHostMessage);
          document.addEventListener('message', handleHostMessage);

          setTimeout(function() {
            map.invalidateSize();
            postToHost({ type: 'MAP_READY' });
          }, 150);

          window.addEventListener('resize', function() {
            map.invalidateSize();
          });
        </script>
      </body>
      </html>
    `;
  }, []);

  const webViewSource = useMemo(() => ({ html: initialMapHtml }), [initialMapHtml]);

  return (
    <SafeAreaView
      edges={isFullscreen ? ["left", "right"] : ["top", "left", "right"]}
      className="flex-1 bg-[#f8fafc]"
    >
      <StatusBar
        style={isFullscreen && mapMode === "SATELLITE" ? "light" : "dark"}
      />

      <View className="flex-1 flex-col overflow-hidden">
        {/* HEADER & SEARCH BAR (Hidden in fullscreen mode) */}
        {!isFullscreen && (
          <View className="bg-white border-b border-slate-200 px-4 pt-3 pb-2.5 z-30 shadow-xs">
            <View className="flex-row items-center justify-between mb-2.5">
              <View className="flex-row items-center flex-1 pr-3">
                <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-2.5">
                  <Ionicons name="map" size={18} color="#4d6029" />
                </View>
                <View className="flex-1">
                  <Text
                    className="text-base font-poppins-bold text-[#0f172a]"
                    numberOfLines={1}
                  >
                    Distribution Box Map
                  </Text>
                  <Text
                    className="text-[11px] font-poppins text-[#64748b]"
                    numberOfLines={1}
                  >
                    Iligan City Network Grid · {filteredPins.length} Nodes
                  </Text>
                </View>
              </View>

              {/* Full Screen Toggle Button */}
              <TouchableOpacity
                onPress={toggleFullscreen}
                className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 items-center justify-center active:bg-slate-100"
                activeOpacity={0.8}
                accessibilityLabel="Full Screen Map"
              >
                <MaterialCommunityIcons
                  name="fullscreen"
                  size={20}
                  color="#334155"
                />
              </TouchableOpacity>
            </View>

            {/* Search Box Input */}
            <View className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex-row items-center mb-2.5">
              <Ionicons name="search" size={15} color="#64748b" />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search by box code (e.g. DB-MN-01), street, or zone..."
                placeholderTextColor="#94a3b8"
                className="flex-1 ml-2 text-xs font-poppins text-[#0f172a]"
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery("")}>
                  <Ionicons name="close-circle" size={16} color="#94a3b8" />
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="flex-row gap-1.5"
            >
              <TouchableOpacity
                onPress={() => setActiveFilter("ALL")}
                className={`px-3 py-1.5 rounded-full border ${
                  activeFilter === "ALL"
                    ? "bg-[#4d6029] border-[#4d6029]"
                    : "bg-white border-slate-200"
                }`}
              >
                <Text
                  className={`text-[11px] font-poppins-bold ${
                    activeFilter === "ALL" ? "text-white" : "text-[#64748b]"
                  }`}
                >
                  All Boxes ({boxes.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveFilter("ACTIVE")}
                className={`px-3 py-1.5 rounded-full border ${
                  activeFilter === "ACTIVE"
                    ? "bg-[#4d6029] border-[#4d6029]"
                    : "bg-white border-slate-200"
                }`}
              >
                <Text
                  className={`text-[11px] font-poppins-bold ${
                    activeFilter === "ACTIVE" ? "text-white" : "text-[#4d6029]"
                  }`}
                >
                  Tagged ({activeCount})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveFilter("NEEDS_TAG")}
                className={`px-3 py-1.5 rounded-full border ${
                  activeFilter === "NEEDS_TAG"
                    ? "bg-[#d97706] border-[#d97706]"
                    : "bg-white border-slate-200"
                }`}
              >
                <Text
                  className={`text-[11px] font-poppins-bold ${
                    activeFilter === "NEEDS_TAG" ? "text-white" : "text-amber-700"
                  }`}
                >
                  Needs Tag ({needsTagCount})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveFilter("ISSUE")}
                className={`px-3 py-1.5 rounded-full border ${
                  activeFilter === "ISSUE"
                    ? "bg-[#dc2626] border-[#dc2626]"
                    : "bg-white border-slate-200"
                }`}
              >
                <Text
                  className={`text-[11px] font-poppins-bold ${
                    activeFilter === "ISSUE" ? "text-white" : "text-rose-700"
                  }`}
                >
                  Issues ({issueCount})
                </Text>
              </TouchableOpacity>
            </ScrollView>

            {/* Offline Cache Status Banner */}
            {isOfflineCache && (
              <OfflineCacheBanner
                lastSyncTime={lastSyncTime}
                onRetry={() => reloadMapData(true)}
                retrying={refreshing}
                className="mt-2.5"
              />
            )}
          </View>
        )}

        {/* FULL INTERACTIVE GOOGLE MAP CONTAINER */}
        <View className="flex-1 relative bg-[#e2e8f0] overflow-hidden">
          {loading && boxes.length === 0 && (
            <View className="absolute inset-0 z-20 bg-white/80 items-center justify-center">
              <ActivityIndicator size="large" color="#4d6029" />
              <Text className="text-xs font-poppins-medium text-slate-600 mt-2">
                Loading network grid nodes...
              </Text>
            </View>
          )}

          {!loading && boxes.length === 0 && (
            <View className="absolute top-4 left-4 right-4 z-20 bg-white/95 rounded-2xl p-4 shadow-md border border-slate-200 items-center">
              <Text className="text-xs font-poppins-bold text-[#0f172a]">
                No distribution boxes found
              </Text>
              <Text className="text-[11px] font-poppins text-slate-500 text-center mt-0.5">
                {error || "Registered distribution boxes will appear on this map."}
              </Text>
            </View>
          )}

          {!loading && boxes.length > 0 && filteredPins.length === 0 && (
            <View className="absolute top-16 left-4 right-4 z-20 bg-white/95 rounded-2xl p-3.5 shadow-md border border-slate-200 flex-row items-center justify-between">
              <View className="flex-1 mr-2">
                <Text className="text-xs font-poppins-bold text-[#0f172a]">
                  No matching boxes on map
                </Text>
                <Text className="text-[11px] font-poppins text-slate-500">
                  Clear search or status filter to show all {boxes.length} boxes.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setSearchQuery("");
                  setActiveFilter("ALL");
                }}
                className="bg-[#4d6029] px-3 py-1.5 rounded-xl"
              >
                <Text className="text-[11px] font-poppins-bold text-white">
                  Reset
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Floating Map Notice Banner (GPS / Maps errors) */}
          {mapNotice && (
            <View
              style={{
                top: isFullscreen ? Math.max(insets.top, 16) + 56 : 12,
              }}
              className="absolute left-14 right-14 z-40 bg-slate-900/95 px-3.5 py-2.5 rounded-2xl shadow-lg flex-row items-center justify-between border border-slate-700"
            >
              <Ionicons name="alert-circle" size={16} color="#fbbf24" />
              <Text className="text-[11px] font-poppins-medium text-white ml-2 flex-1">
                {mapNotice}
              </Text>
              <TouchableOpacity onPress={() => setMapNotice(null)}>
                <Ionicons name="close" size={15} color="#cbd5e1" />
              </TouchableOpacity>
            </View>
          )}

          {/* Floating Exit Fullscreen Button (Fullscreen mode) */}
          {isFullscreen && (
            <TouchableOpacity
              onPress={toggleFullscreen}
              style={{ top: Math.max(insets.top, 16) + 6 }}
              className="absolute left-3 z-30 flex-row items-center bg-white px-3.5 py-2.5 rounded-2xl border border-slate-200/90 shadow-md active:opacity-80"
              activeOpacity={0.8}
              accessibilityLabel="Exit Fullscreen"
            >
              <MaterialCommunityIcons
                name="fullscreen-exit"
                size={18}
                color="#0f172a"
              />
              <Text className="text-xs font-poppins-bold text-[#0f172a] ml-1.5">
                Exit Fullscreen
              </Text>
            </TouchableOpacity>
          )}

          {/* Floating Locate Me GPS Button (positioned top-left to never collide with top-right Leaflet layer switcher) */}
          <TouchableOpacity
            onPress={() => refreshUserLocation(true)}
            disabled={isLocating}
            style={{
              top: isFullscreen ? Math.max(insets.top, 16) + 58 : 12,
              left: 12,
              width: 40,
              height: 40,
            }}
            className="absolute z-30 bg-white rounded-xl border border-slate-200/90 shadow-md items-center justify-center active:bg-slate-50"
            activeOpacity={0.8}
            accessibilityLabel="Locate my position"
          >
            {isLocating ? (
              <ActivityIndicator size="small" color="#2563eb" />
            ) : (
              <Ionicons
                name="locate"
                size={20}
                color={userCoords ? "#2563eb" : "#475569"}
              />
            )}
          </TouchableOpacity>

          {/* Offline Fallback List when map tiles / Leaflet CDN cannot load */}
          {(mapLoadError || (isOfflineCache && mapReadyTick === 0)) &&
          filteredPins.length > 0 ? (
            <ScrollView
              className="flex-1 bg-[#f8fafc] px-3.5 pt-14"
              contentContainerStyle={{ paddingBottom: 32 }}
            >
              <View className="bg-amber-50 border border-amber-200 rounded-2xl p-3 mb-3 flex-row items-center">
                <Ionicons name="cloud-offline" size={18} color="#d97706" />
                <Text className="text-[11px] font-poppins-medium text-amber-900 ml-2 flex-1">
                  Offline Map Fallback — Showing {filteredPins.length} cached
                  pole locations. Tap any box to inspect or navigate.
                </Text>
              </View>
              {filteredPins.map((pin) => {
                const sc = getStatusColor(pin.status);
                return (
                  <TouchableOpacity
                    key={pin.id}
                    onPress={() => setSelectedPin(pin)}
                    activeOpacity={0.8}
                    className="bg-white border border-slate-200 rounded-2xl p-3.5 mb-2.5 flex-row items-center justify-between shadow-sm"
                  >
                    <View className="flex-1 mr-2">
                      <View className="flex-row items-center gap-2">
                        <Text className="text-xs font-mono font-bold text-[#0f172a]">
                          {pin.code}
                        </Text>
                        <View
                          className={`px-2 py-0.5 rounded-md border ${sc.lightBg} ${sc.border}`}
                        >
                          <Text className={`text-[9px] font-poppins-bold ${sc.text}`}>
                            {sc.label}
                          </Text>
                        </View>
                      </View>
                      <Text
                        className="text-xs font-poppins-semibold text-[#334155] mt-0.5"
                        numberOfLines={1}
                      >
                        {pin.siteName}
                      </Text>
                      <Text
                        className="text-[10px] font-poppins text-[#64748b]"
                        numberOfLines={1}
                      >
                        {pin.address} · {pin.latitude.toFixed(4)},{" "}
                        {pin.longitude.toFixed(4)}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : isWeb ? (
            <iframe
              ref={iframeRef}
              title="Technician Distribution Box Map"
              srcDoc={initialMapHtml}
              onLoad={() => setMapReadyTick((t) => t + 1)}
              style={{
                width: "100%",
                height: "100%",
                border: 0,
              }}
            />
          ) : (
            <WebView
              ref={webViewRef}
              originWhitelist={["*"]}
              source={webViewSource}
              onMessage={handleNativeMessage}
              onLoadEnd={() => setMapReadyTick((t) => t + 1)}
              onError={() => setMapLoadError(true)}
              onRenderProcessGone={() => {
                webViewRef.current?.reload();
              }}
              onContentProcessDidTerminate={() => {
                webViewRef.current?.reload();
              }}
              onShouldStartLoadWithRequest={(req) => {
                const url = req.url || "";
                if (
                  url === "about:blank" ||
                  url.startsWith("data:") ||
                  url.startsWith("https://unpkg.com") ||
                  url.startsWith("https://mt")
                ) {
                  return true;
                }
                return false;
              }}
              style={{ flex: 1 }}
              javaScriptEnabled
              domStorageEnabled
            />
          )}

          {/* BOTTOM SELECTED PIN SLIDE-UP PREVIEW CARD */}
          {selectedPin && (
            <View
              style={{
                bottom: isFullscreen ? Math.max(insets.bottom, 12) + 6 : 12,
              }}
              className="absolute left-3 right-3 bg-white rounded-3xl p-4 shadow-2xl border border-slate-200 z-30"
            >
              <View className="flex-row items-center justify-between pb-2 border-b border-slate-100 mb-2.5">
                <View className="flex-row items-center flex-wrap gap-1.5 flex-1 pr-2">
                  <Text className="text-base font-mono font-bold text-[#0f172a]">
                    {selectedPin.code}
                  </Text>
                  <View
                    className={`px-2 py-0.5 rounded-md ${
                      getStatusColor(selectedPin.status).lightBg
                    } border ${getStatusColor(selectedPin.status).border}`}
                  >
                    <Text
                      className={`text-[10px] font-poppins-bold ${
                        getStatusColor(selectedPin.status).text
                      }`}
                    >
                      {getStatusColor(selectedPin.status).label}
                    </Text>
                  </View>
                  {selectedPinProximity && (
                    <View
                      className={`px-2 py-0.5 rounded-full border ${selectedPinProximity.badgeBg} ${selectedPinProximity.badgeBorder}`}
                    >
                      <Text
                        className={`text-[10px] font-poppins-bold ${selectedPinProximity.badgeText}`}
                      >
                        📍 {selectedPinProximity.badgeLabel}
                      </Text>
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  onPress={() => setSelectedPin(null)}
                  className="w-7 h-7 rounded-full bg-slate-100 items-center justify-center"
                >
                  <Ionicons name="close" size={16} color="#64748b" />
                </TouchableOpacity>
              </View>

              {/* Site Name & Address */}
              <Text className="text-xs font-poppins-bold text-[#0f172a] mb-0.5">
                {selectedPin.siteName}
              </Text>
              <Text className="text-[11px] font-poppins text-[#64748b] mb-3.5">
                {selectedPin.address} · {selectedPin.zone}
              </Text>

              {/* Action Buttons */}
              <View className="flex-row gap-2">
                {selectedPin.status === "NEEDS_TAG" ? (
                  <TouchableOpacity
                    onPress={() => router.push("/user/scanner")}
                    className="flex-1 bg-[#4d6029] py-2.5 rounded-xl flex-row items-center justify-center shadow-xs active:opacity-90"
                  >
                    <Image
                      source={require("@/assets/images/app-logo-white.png")}
                      style={{ width: 16, height: 16 }}
                      resizeMode="contain"
                    />
                    <Text className="text-xs font-poppins-bold text-white ml-1.5">
                      Scan Box QR
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    onPress={handleOpenSelectedPinDetails}
                    className="flex-1 bg-[#4d6029] py-2.5 rounded-xl flex-row items-center justify-center shadow-xs active:opacity-90"
                  >
                    <Ionicons name="cube-outline" size={15} color="#ffffff" />
                    <Text className="text-xs font-poppins-bold text-white ml-1.5">
                      Open Details
                    </Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  onPress={async () => {
                    if (selectedPin) {
                      const opened = await openGoogleMapsNavigation(
                        selectedPin.latitude,
                        selectedPin.longitude,
                        selectedPin.siteName,
                      );
                      if (!opened) {
                        showMapNotice(
                          "Unable to launch Google Maps for this box.",
                        );
                      }
                    }
                  }}
                  className="bg-[#4d6029]/10 border border-[#4d6029]/25 py-2.5 px-3 rounded-xl flex-row items-center justify-center active:bg-[#4d6029]/20"
                  activeOpacity={0.8}
                >
                  <Ionicons name="navigate" size={15} color="#4d6029" />
                  <Text className="text-xs font-poppins-bold text-[#4d6029] ml-1">
                    Navigate
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setShowDetailModal(true)}
                  className="bg-slate-100 border border-slate-200 py-2.5 px-3 rounded-xl flex-row items-center justify-center active:opacity-90"
                >
                  <Ionicons
                    name="information-circle-outline"
                    size={16}
                    color="#334155"
                  />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* DETAILED BOX SPECIFICATIONS MODAL */}
        <Modal
          visible={showDetailModal}
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={() => setShowDetailModal(false)}
        >
          <View className="flex-1 bg-black/60 items-center justify-center p-4">
            <View className="bg-white rounded-3xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 max-h-[85%] flex-col">
              <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
                <View className="flex-row items-center">
                  <View className="w-9 h-9 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-2.5">
                    <MaterialCommunityIcons
                      name="cube-outline"
                      size={20}
                      color="#4d6029"
                    />
                  </View>
                  <View>
                    <Text className="text-base font-mono font-bold text-[#0f172a]">
                      {selectedPin?.code}
                    </Text>
                    <Text className="text-[11px] font-poppins text-[#64748b]">
                      {selectedPin?.tier}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={() => setShowDetailModal(false)}
                  className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center"
                >
                  <Ionicons name="close" size={18} color="#64748b" />
                </TouchableOpacity>
              </View>

              {selectedPin && (
                <ScrollView
                  className="my-3 shrink"
                  showsVerticalScrollIndicator={false}
                >
                  {/* Active Hardware Issue Alert */}
                  {selectedPin.status === "ISSUE" && (
                    <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3 mb-3">
                      <View className="flex-row items-center mb-1">
                        <Ionicons name="warning" size={15} color="#dc2626" />
                        <Text className="text-xs font-poppins-bold text-rose-900 ml-1.5">
                          Active Hardware Issue Reported
                        </Text>
                      </View>
                      <Text className="text-[11px] font-poppins text-rose-700">
                        {selectedPin.latestIssue?.notes ||
                          "Physical damage or component fault observed during field inspection. Inspection/repair required."}
                      </Text>
                      {selectedPin.latestIssue?.reportedBy && (
                        <Text className="text-[10px] font-poppins text-rose-500 mt-1">
                          Reported by {selectedPin.latestIssue.reportedBy} ·{" "}
                          {selectedPin.latestIssue.reportedAt}
                        </Text>
                      )}
                    </View>
                  )}

                  {/* Location & Parent */}
                  <View className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100 mb-3">
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="text-[10px] font-poppins-bold text-[#64748b] uppercase tracking-wider">
                        Installation Site
                      </Text>
                      {selectedPinProximity && (
                        <View
                          className={`px-2 py-0.5 rounded-full border ${selectedPinProximity.badgeBg} ${selectedPinProximity.badgeBorder}`}
                        >
                          <Text
                            className={`text-[9px] font-poppins-bold ${selectedPinProximity.badgeText}`}
                          >
                            📍 {selectedPinProximity.badgeLabel}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text className="text-xs font-poppins-bold text-[#0f172a] mb-0.5">
                      {selectedPin.siteName}
                    </Text>
                    <Text className="text-[11px] font-poppins text-[#64748b] mb-2">
                      {selectedPin.address}
                    </Text>

                    <View className="flex-row justify-between pt-2 border-t border-slate-200/60">
                      <Text className="text-[11px] font-poppins text-[#64748b]">
                        Parent Upstream Node:
                      </Text>
                      <Text className="text-[11px] font-mono font-bold text-[#0f172a]">
                        {selectedPin.parentCode || (selectedPin.category === "MAIN_BOX" ? "Root Feeder Node" : "None / Standalone")}
                      </Text>
                    </View>
                  </View>

                  {/* Enclosure Capacity & GIS Summary */}
                  <View className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100 mb-3">
                    <Text className="text-[10px] font-poppins-bold text-[#64748b] uppercase tracking-wider mb-2">
                      Enclosure Summary
                    </Text>
                    <View className="gap-1.5">
                      <View className="flex-row justify-between">
                        <Text className="text-xs font-poppins text-[#64748b]">
                          Port Capacity:
                        </Text>
                        <Text className="text-xs font-mono font-bold text-[#0f172a]">
                          {selectedPin.portsUsed} / {selectedPin.totalPorts}{" "}
                          Active
                        </Text>
                      </View>
                      <View className="flex-row justify-between">
                        <Text className="text-xs font-poppins text-[#64748b]">
                          Registered Subscribers:
                        </Text>
                        <Text className="text-xs font-mono font-bold text-[#0f172a]">
                          {selectedPin.clientsCount}
                        </Text>
                      </View>
                      <View className="flex-row justify-between">
                        <Text className="text-xs font-poppins text-[#64748b]">
                          Pole Coordinates:
                        </Text>
                        <Text className="text-xs font-mono font-bold text-[#0f172a]">
                          {selectedPin.latitude.toFixed(4)},{" "}
                          {selectedPin.longitude.toFixed(4)}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Hardware Equipment Items */}
                  <View className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100 mb-3">
                    <Text className="text-[10px] font-poppins-bold text-[#64748b] uppercase tracking-wider mb-2">
                      Internal Equipment Checklist
                    </Text>
                    {(selectedPin.equipmentItems || []).map((item, idx) => (
                      <View
                        key={idx}
                        className="flex-row items-center mb-1.5 last:mb-0"
                      >
                        <Ionicons
                          name="checkmark-circle"
                          size={14}
                          color="#4d6029"
                        />
                        <Text className="text-xs font-poppins text-[#334155] ml-2">
                          {item}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {/* Audit Trail */}
                  <View className="p-3 bg-slate-100 rounded-xl">
                    <Text className="text-[10px] font-poppins text-[#64748b]">
                      Last Verified By:{" "}
                      <Text className="font-poppins-bold text-[#0f172a]">
                        {selectedPin.lastScannedBy || "Unverified"}
                      </Text>{" "}
                      ({selectedPin.lastScannedAt || "Pending Field Audit"})
                    </Text>
                  </View>
                </ScrollView>
              )}

              {/* Modal Bottom Actions */}
              <View className="pt-3 border-t border-slate-100 flex-row gap-2">
                <TouchableOpacity
                  onPress={() => {
                    if (selectedPin) {
                      openGoogleMapsNavigation(
                        selectedPin.latitude,
                        selectedPin.longitude,
                        selectedPin.siteName
                      );
                    }
                  }}
                  className="flex-1 bg-[#4d6029]/10 border border-[#4d6029]/25 py-3 rounded-xl flex-row items-center justify-center active:bg-[#4d6029]/20"
                >
                  <Ionicons name="navigate" size={16} color="#4d6029" />
                  <Text className="text-xs font-poppins-bold text-[#4d6029] ml-1.5">
                    Navigate to Box
                  </Text>
                  <Ionicons
                    name="open-outline"
                    size={12}
                    color="#4d6029"
                    style={{ marginLeft: 3, opacity: 0.7 }}
                  />
                </TouchableOpacity>

                {selectedPin?.status === "NEEDS_TAG" ? (
                  <TouchableOpacity
                    onPress={() => {
                      setShowDetailModal(false);
                      router.push("/user/scanner");
                    }}
                    className="flex-1 bg-[#4d6029] py-3 rounded-xl flex-row items-center justify-center shadow-xs active:opacity-90"
                  >
                    <Image
                      source={require("@/assets/images/app-logo-white.png")}
                      style={{ width: 17, height: 17 }}
                      resizeMode="contain"
                    />
                    <Text className="text-xs font-poppins-bold text-white ml-2">
                      Scan QR
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    onPress={handleOpenSelectedPinDetails}
                    className="flex-1 bg-[#4d6029] py-3 rounded-xl flex-row items-center justify-center shadow-xs active:opacity-90"
                  >
                    <Ionicons name="cube-outline" size={16} color="#ffffff" />
                    <Text className="text-xs font-poppins-bold text-white ml-1.5">
                      Open Details
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </SafeAreaView>
  );
}
