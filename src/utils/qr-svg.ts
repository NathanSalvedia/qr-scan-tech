import QRCode from "qrcode";

export interface QrSvgOptions {
  margin?: number;
  darkColor?: string;
  lightColor?: string;
}

const qrSvgCache = new Map<string, string>();

/**
 * Synchronously generates a crisp, self-contained SVG QR code string locally
 * without leaking tokens to external QR APIs or suffering lazy image load failures when printing.
 */
export function generateQrSvgMarkup(
  data: string,
  options: QrSvgOptions = {},
): string {
  const safeData = String(data || "SCANOPS").trim() || "SCANOPS";
  const margin = options.margin ?? 2;
  const darkColor = options.darkColor ?? "#0f172a";
  const lightColor = options.lightColor ?? "#ffffff";
  const cacheKey = `${safeData}|${margin}|${darkColor}|${lightColor}`;

  const cached = qrSvgCache.get(cacheKey);
  if (cached) return cached;

  const qr = QRCode.create(safeData, { errorCorrectionLevel: "M" });
  const moduleCount = qr.modules.size;
  const totalSize = moduleCount + margin * 2;

  const pathParts: string[] = [];
  for (let row = 0; row < moduleCount; row++) {
    let runStart = -1;
    for (let col = 0; col <= moduleCount; col++) {
      const isDark = col < moduleCount && Boolean(qr.modules.get(row, col));
      if (isDark && runStart === -1) {
        runStart = col;
      } else if (!isDark && runStart !== -1) {
        const runLen = col - runStart;
        pathParts.push(`M${runStart + margin},${row + margin}h${runLen}v1h-${runLen}z`);
        runStart = -1;
      }
    }
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalSize} ${totalSize}" shape-rendering="crispEdges" width="100%" height="100%">` +
    `<rect width="${totalSize}" height="${totalSize}" fill="${lightColor}"/>` +
    `<path d="${pathParts.join("")}" fill="${darkColor}"/>` +
    `</svg>`;

  // Cap cache size to avoid unbounded growth in long admin sessions
  if (qrSvgCache.size > 500) {
    qrSvgCache.clear();
  }
  qrSvgCache.set(cacheKey, svg);
  return svg;
}

/**
 * Generates an inline data:image/svg+xml URI for instant local rendering in <img>/<Image> on Web.
 */
export function generateQrDataUri(
  data: string,
  options: QrSvgOptions = {},
): string {
  const svg = generateQrSvgMarkup(data, options);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
