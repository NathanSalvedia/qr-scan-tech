import { STANDARD_HARDWARE_CATALOG } from "@/constants/distribution-boxes";
import { SubscriberRecord } from "@/services/subscribers";
import { generateQrSvgMarkup } from "@/utils/qr-svg";
import { BoxKpiStats, DistributionBox } from "./types";

export const escapeHtml = (value: string | number | null | undefined): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const mapApiBox = (b: any): DistributionBox => ({
  id: b.id,
  code: b.code,
  category: b.category,
  parentCode: b.parentCode || b.parent_code,
  siteName: b.siteName || b.site_name,
  address: b.address,
  mountingType: b.mountingType || b.mounting_type || "Utility Pole",
  poleNumber: b.poleNumber || b.pole_number || "",
  latitude: Number(b.latitude) || 8.232,
  longitude:
    Number(b.longitude) >= 20 && Number(b.longitude) <= 35
      ? Number(b.longitude) + 100
      : Number(b.longitude) || 124.248,
  status: b.status || "NEEDS_TAG",
  totalPorts: Number(b.totalPorts || b.total_ports) || 24,
  activePorts: Array.isArray(b.clients)
    ? b.clients.filter((c: any) => c.status === "CONNECTED").length
    : b.portsUsed || 0,
  equipment: Array.isArray(b.equipment)
    ? b.equipment
    : (b.equipmentItems || []).map((name: string, i: number) => ({
        id: `eq-${i}`,
        name,
        type: "Equipment",
        status: "OPERATIONAL" as const,
      })),
  clients: Array.isArray(b.clients) ? b.clients : [],
  qrToken: b.qrToken || b.qr_token || `ScanOps-Box-${b.code}`,
  lastScanned: b.lastScanned || b.last_scanned_at || b.lastScannedAt || "Never",
  lastScannedBy: b.lastScannedBy || b.last_scanned_by,
  lastScannedAt: b.lastScannedAt || b.last_scanned_at,
  latestScanDistanceMeters:
    b.latestScanDistanceMeters !== undefined &&
    b.latestScanDistanceMeters !== null
      ? Number(b.latestScanDistanceMeters)
      : null,
  latestScanLocationVerified:
    b.latestScanLocationVerified !== undefined &&
    b.latestScanLocationVerified !== null
      ? Boolean(b.latestScanLocationVerified)
      : undefined,
  latestIssue: b.latestIssue || null,
  notes: b.notes || "",
});

export const computeBoxKpiStats = (boxes: DistributionBox[]): BoxKpiStats => {
  let mainBoxesCount = 0;
  let subBoxesCount = 0;
  let taggedBoxesCount = 0;
  let pendingTagCount = 0;
  let issuesCount = 0;

  for (const b of boxes) {
    if (b.category === "MAIN_BOX") mainBoxesCount++;
    else if (b.category === "SUB_BOX") subBoxesCount++;

    if (b.status === "ACTIVE") taggedBoxesCount++;
    else if (b.status === "NEEDS_TAG") pendingTagCount++;
    else if (b.status === "ISSUE") issuesCount++;
  }

  const totalBoxes = boxes.length;
  const taggedPercentage =
    totalBoxes > 0 ? ((taggedBoxesCount / totalBoxes) * 100).toFixed(1) : "0";

  return {
    totalBoxes,
    mainBoxesCount,
    subBoxesCount,
    taggedBoxesCount,
    taggedPercentage,
    pendingTagCount,
    issuesCount,
  };
};

export const extractPortNumber = (portVal: string | number): number => {
  if (typeof portVal === "number") return portVal;
  return parseInt(String(portVal).replace(/\D/g, ""), 10) || 0;
};

export const formatPortLabel = (portNum: number): string =>
  `Port ${portNum < 10 ? "0" + portNum : portNum}`;

export const getAvailablePorts = (box: DistributionBox | null): string[] => {
  if (!box) return [];
  const occupiedNums = new Set(
    box.clients.map((c) => extractPortNumber(c.port)).filter((n) => n > 0),
  );
  const available: string[] = [];
  for (let i = 1; i <= box.totalPorts; i++) {
    if (!occupiedNums.has(i)) {
      available.push(formatPortLabel(i));
    }
  }
  return available;
};

export const findExistingSubscriberConnection = (
  accountNumber: string,
  boxes: DistributionBox[],
  liveDirectory: SubscriberRecord[],
): { boxCode: string; port: string; clientName: string } | null => {
  const clean = String(accountNumber || "")
    .replace(/\D/g, "")
    .trim();
  if (!clean) return null;

  for (const b of boxes) {
    const found = b.clients.find(
      (c) =>
        String(c.accountNumber).replace(/\D/g, "") === clean ||
        String(c.accountNumber).trim().toUpperCase() ===
          String(accountNumber).trim().toUpperCase(),
    );
    if (found) {
      return {
        boxCode: b.code,
        port: formatPortLabel(extractPortNumber(found.port)),
        clientName: found.name,
      };
    }
  }

  const dirMatch = liveDirectory.find(
    (s: any) =>
      (String(s.accountNumber).replace(/\D/g, "") === clean ||
        s.accountNumber === accountNumber) &&
      s.status === "ACTIVE" &&
      (s.assignedPort || s.assignedBoxId),
  );
  if (dirMatch) {
    const matchedBox = boxes.find((b) => b.id === dirMatch.assignedBoxId);
    return {
      boxCode: matchedBox?.code || "Assigned Box",
      port: dirMatch.assignedPort
        ? formatPortLabel(extractPortNumber(dirMatch.assignedPort))
        : "Assigned Port",
      clientName: dirMatch.customerName || dirMatch.name || "",
    };
  }

  return null;
};

export const getNextBoxCode = (
  cat: "MAIN_BOX" | "SUB_BOX",
  currentBoxes: DistributionBox[],
): string => {
  const prefix = cat === "MAIN_BOX" ? "DB-MN-" : "DB-SB-";
  const numbers = currentBoxes
    .filter((b) => b.category === cat && b.code.startsWith(prefix))
    .map((b) => {
      const parsed = parseInt(b.code.replace(prefix, ""), 10);
      return isNaN(parsed) ? 0 : parsed;
    });
  const maxNum = numbers.length > 0 ? Math.max(...numbers) : 0;
  const nextNum = maxNum + 1;
  return `${prefix}${nextNum < 10 ? "0" : ""}${nextNum}`;
};

export const isOpticalEquipmentItem = (eqName: string): boolean => {
  const catalogItem = STANDARD_HARDWARE_CATALOG.find((c) => c.name === eqName);
  if (catalogItem?.category === "Optical Equipment") return true;
  return /optical|fiber|splitter/i.test(eqName);
};

export const getDynamicPortOptions = (
  category: "MAIN_BOX" | "SUB_BOX",
  selectedEquipment: string[],
): { value: string; label: string }[] => {
  const isFbt = selectedEquipment.includes("FBT Optical Splitter");
  const isPlc = selectedEquipment.includes("PLC Optical Splitter");

  if (isFbt && !isPlc) {
    const ports =
      category === "SUB_BOX" ? ["2", "4", "8"] : ["2", "4", "8", "16"];
    return ports.map((p) => ({
      value: p,
      label: `${p} Ports (1:${p} FBT Split)`,
    }));
  }

  if (isPlc && !isFbt) {
    const ports =
      category === "SUB_BOX"
        ? ["8", "16", "24", "32"]
        : ["8", "16", "24", "32", "48", "64"];
    return ports.map((p) => ({
      value: p,
      label: `${p} Ports (1:${p} PLC Split)`,
    }));
  }

  const ports =
    category === "SUB_BOX"
      ? ["8", "16", "24"]
      : ["8", "16", "24", "32", "48"];
  return ports.map((p) => ({
    value: p,
    label: `${p} Ports`,
  }));
};

export const parseCoordinatePairInput = (
  raw: string,
): { lat: string; lon: string } | null => {
  const mapsMatch = raw.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (mapsMatch) {
    return { lat: mapsMatch[1], lon: mapsMatch[2] };
  }
  if (
    raw.includes(",") ||
    (raw.includes(" ") && raw.trim().split(/\s+/).length === 2)
  ) {
    const parts = raw
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      parts.length >= 2 &&
      !isNaN(Number(parts[0])) &&
      !isNaN(Number(parts[1]))
    ) {
      return { lat: parts[0], lon: parts[1] };
    }
  }
  return null;
};

export const getClosestMainBox = (
  latStr: string,
  lonStr: string,
  boxes: DistributionBox[],
): { box: DistributionBox; distanceKm: number } | null => {
  const lat = parseFloat(latStr);
  const lon = parseFloat(lonStr);
  if (isNaN(lat) || isNaN(lon)) return null;

  const mainBoxes = boxes.filter(
    (b) =>
      b.category === "MAIN_BOX" &&
      !isNaN(Number(b.latitude)) &&
      !isNaN(Number(b.longitude)),
  );
  if (mainBoxes.length === 0) return null;

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const haversineKm = (
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ) => {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  let closest = mainBoxes[0];
  let minDistanceKm = Infinity;

  mainBoxes.forEach((b) => {
    const distKm = haversineKm(lat, lon, Number(b.latitude), Number(b.longitude));
    if (distKm < minDistanceKm) {
      minDistanceKm = distKm;
      closest = b;
    }
  });

  return { box: closest, distanceKm: minDistanceKm };
};

export const getStatusBadge = (status: DistributionBox["status"]) => {
  switch (status) {
    case "ACTIVE":
      return {
        bg: "bg-[#AEAC78]/30 border border-[#AEAC78]/80",
        dot: "bg-[#AEAC78]",
        text: "text-[#2d3416]",
        label: "Tagged & Active",
      };
    case "NEEDS_TAG":
      return {
        bg: "bg-amber-50 border border-amber-200",
        dot: "bg-amber-500",
        text: "text-amber-800",
        label: "Needs QR Tag",
      };
    case "ISSUE":
      return {
        bg: "bg-rose-50 border border-rose-200",
        dot: "bg-rose-500",
        text: "text-rose-700",
        label: "Hardware Alarm",
      };
  }
};

export const buildBoxesCsv = (targetBoxes: DistributionBox[]) => {
  const escapeCsv = (val: string | number | undefined | null) => {
    const str = String(val ?? "");
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    "Box Code",
    "Category",
    "Feeder Parent",
    "Site Name",
    "Street Address",
    "Mounting Type",
    "Status",
    "Active Ports",
    "Total Ports",
    "Port Usage (%)",
    "Latitude",
    "Longitude",
    "QR Token",
    "Notes",
  ];

  const rows = targetBoxes.map((box) => {
    const usagePct =
      box.totalPorts > 0
        ? Math.min(100, Math.round((box.activePorts / box.totalPorts) * 100))
        : 0;
    return [
      box.code,
      box.category === "MAIN_BOX"
        ? "Main Distribution Box"
        : "Sub-Distribution Box",
      box.parentCode || "",
      box.siteName,
      box.address,
      box.mountingType || "Utility Pole",
      box.status,
      box.activePorts,
      box.totalPorts,
      `${usagePct}%`,
      Number(box.latitude).toFixed(6),
      Number(box.longitude).toFixed(6),
      box.qrToken,
      box.notes || "",
    ]
      .map(escapeCsv)
      .join(",");
  });

  const csvContent = [headers.join(","), ...rows].join("\r\n");
  const today = new Date().toISOString().slice(0, 10);
  const filename = `distribution-boxes-${today}.csv`;

  return { csvContent, filename };
};

export const buildThermalStickerHtml = (
  box: DistributionBox,
  placardHeader = "MULTIFACTORS · ILIGAN",
): string => {
  const qrSvg = generateQrSvgMarkup(box.qrToken || box.code);
  const tierLabel =
    box.category === "MAIN_BOX"
      ? "MAIN DISTRIBUTION BOX"
      : "SUB-DISTRIBUTION BOX";

  const safeCode = escapeHtml(box.code);
  const safeSiteName = escapeHtml(box.siteName || "");
  const safeTier = escapeHtml(tierLabel);
  const safeHeader = escapeHtml(placardHeader);

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>QR Sticker - ${safeCode}</title>
        <style>
          @page { size: 50mm 50mm; margin: 0; }
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            background: #ffffff;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .sticker {
            width: 48mm;
            height: 48mm;
            border: 1.5px dashed #94a3b8;
            border-radius: 8px;
            padding: 2.5mm;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: space-between;
            text-align: center;
          }
          .header { font-size: 7.5px; font-weight: 800; color: #0f172a; letter-spacing: 0.5px; text-transform: uppercase; }
          .qr-box { width: 26mm; height: 26mm; display: flex; align-items: center; justify-content: center; }
          .qr-box svg { width: 26mm; height: 26mm; display: block; }
          .code { font-size: 12px; font-weight: 800; color: #0f172a; line-height: 1.1; }
          .tier { font-size: 6.5px; font-weight: 700; color: #4d6029; text-transform: uppercase; }
          .site { font-size: 6.5px; color: #475569; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        </style>
      </head>
      <body>
        <div class="sticker">
          <div class="header">${safeHeader}</div>
          <div class="qr-box">${qrSvg}</div>
          <div>
            <div class="code">${safeCode}</div>
            <div class="tier">${safeTier}</div>
            <div class="site">${safeSiteName}</div>
          </div>
        </div>
        <script>
          setTimeout(function() { window.focus(); window.print(); }, 100);
        </script>
      </body>
    </html>
  `;
};
