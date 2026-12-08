import React, { useMemo } from "react";
import { Image, Platform, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { generateQrDataUri, generateQrSvgMarkup } from "@/utils/qr-svg";

interface LocalQrCodeProps {
  value: string;
  size?: number;
  className?: string;
}

/**
 * Cross-platform local QR code renderer:
 * - Web: renders an inline SVG data URI via Image (instant, offline, crisp vector print output)
 * - Native (iOS/Android): renders via react-native-svg SvgXml
 */
export function LocalQrCode({ value, size = 160, className }: LocalQrCodeProps) {
  const safeValue = value || "SCANOPS";
  const svgMarkup = useMemo(() => generateQrSvgMarkup(safeValue), [safeValue]);
  const dataUri = useMemo(() => generateQrDataUri(safeValue), [safeValue]);

  if (Platform.OS === "web") {
    return (
      <Image
        source={{ uri: dataUri }}
        style={{ width: size, height: size }}
        className={className}
        resizeMode="contain"
        accessibilityLabel={`QR Code for ${safeValue}`}
      />
    );
  }

  return (
    <View style={{ width: size, height: size }} className={className}>
      <SvgXml xml={svgMarkup} width="100%" height="100%" />
    </View>
  );
}
