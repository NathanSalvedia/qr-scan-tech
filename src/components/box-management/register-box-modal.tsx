import { STANDARD_HARDWARE_CATALOG } from "@/constants/distribution-boxes";
import { boxService } from "@/services/boxes";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import {
  DistributionBox,
  RegisterFormErrors,
  STANDARD_BOX_KITS,
} from "./types";
import {
  extractPortNumber,
  getClosestMainBox,
  getDynamicPortOptions,
  getNextBoxCode,
  isOpticalEquipmentItem,
  parseCoordinatePairInput,
} from "./utils";

interface RegisterBoxModalProps {
  visible: boolean;
  editingBox: DistributionBox | null;
  boxes: DistributionBox[];
  onClose: () => void;
  onSaved: (savedBox: DistributionBox, isEdit: boolean) => void;
}

const getInitialHydratedEquipment = (
  editingBox: DistributionBox | null,
): string[] => {
  if (!editingBox) return [];
  const existingEqNames =
    Array.isArray(editingBox.equipment) && editingBox.equipment.length > 0
      ? editingBox.equipment.map((e) => e.name)
      : [];
  const hasOpticalInExisting = existingEqNames.some(isOpticalEquipmentItem);
  return hasOpticalInExisting
    ? existingEqNames
    : [
        editingBox.totalPorts <= 8
          ? "FBT Optical Splitter"
          : "PLC Optical Splitter",
        ...existingEqNames,
      ];
};

export function RegisterBoxModal({
  visible,
  editingBox,
  boxes,
  onClose,
  onSaved,
}: RegisterBoxModalProps) {
  const { width: windowWidth } = useWindowDimensions();
  const isWideModal = windowWidth >= 820;

  const mainBoxes = useMemo(
    () => boxes.filter((b) => b.category === "MAIN_BOX"),
    [boxes],
  );

  const initialEditEquipment = useMemo(
    () => getInitialHydratedEquipment(editingBox),
    [editingBox],
  );

  const [newCategory, setNewCategory] = useState<"MAIN_BOX" | "SUB_BOX">(() =>
    editingBox ? editingBox.category : "SUB_BOX",
  );
  const [newCode, setNewCode] = useState(() =>
    editingBox ? editingBox.code : getNextBoxCode("SUB_BOX", boxes),
  );
  const [newParentCode, setNewParentCode] = useState(() => {
    const firstMain = boxes.find((b) => b.category === "MAIN_BOX")?.code || "";
    return editingBox ? editingBox.parentCode || firstMain : firstMain;
  });
  const [isParentDropdownOpen, setIsParentDropdownOpen] = useState(false);
  const [hasManuallyPickedParent, setHasManuallyPickedParent] = useState(() =>
    Boolean(editingBox),
  );
  const [parentAutoMatchedInfo, setParentAutoMatchedInfo] = useState<
    string | null
  >(null);
  const [newSiteName, setNewSiteName] = useState(() =>
    editingBox ? editingBox.siteName || "" : "",
  );
  const [newAddress, setNewAddress] = useState(() =>
    editingBox ? editingBox.address || "" : "",
  );
  const [newMountingType, setNewMountingType] = useState<
    "Utility Pole" | "Wall Mount" | "Cabinet"
  >(() =>
    editingBox
      ? ((editingBox.mountingType as
          | "Utility Pole"
          | "Wall Mount"
          | "Cabinet") || "Utility Pole")
      : "Utility Pole",
  );
  const [newLatitude, setNewLatitude] = useState(() =>
    editingBox && editingBox.latitude !== undefined && editingBox.latitude !== null
      ? String(editingBox.latitude)
      : "",
  );
  const [newLongitude, setNewLongitude] = useState(() =>
    editingBox &&
    editingBox.longitude !== undefined &&
    editingBox.longitude !== null
      ? String(editingBox.longitude)
      : "",
  );
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geocodingStatus, setGeocodingStatus] = useState<string | null>(null);
  const [newNotes, setNewNotes] = useState(() =>
    editingBox?.notes &&
    !editingBox.notes.startsWith("Installed Hardware:") &&
    !editingBox.notes.startsWith("Standard distribution enclosure.")
      ? editingBox.notes
      : "",
  );
  const [newPorts, setNewPorts] = useState(() =>
    editingBox ? String(editingBox.totalPorts || 8) : "",
  );
  const [newSelectedEquipment, setNewSelectedEquipment] = useState<string[]>(
    () => getInitialHydratedEquipment(editingBox),
  );
  const [isEquipmentDropdownOpen, setIsEquipmentDropdownOpen] = useState(false);
  const [customEquipmentInput, setCustomEquipmentInput] = useState("");
  const [equipmentCatalogFilter, setEquipmentCatalogFilter] =
    useState<string>("ALL");
  const [formErrors, setFormErrors] = useState<RegisterFormErrors>({});
  const [formSubmitError, setFormSubmitError] = useState<string | null>(null);
  const [isSubmittingBox, setIsSubmittingBox] = useState(false);
  const [confirmDiscardRegister, setConfirmDiscardRegister] = useState(false);

  const clearFormError = (field: keyof RegisterFormErrors) => {
    setFormErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    if (formSubmitError) setFormSubmitError(null);
  };

  const duplicateBox = useMemo(() => {
    const normalized = newCode.trim().toUpperCase();
    if (!normalized) return null;
    return (
      boxes.find(
        (b) =>
          b.code.trim().toUpperCase() === normalized &&
          (!editingBox || b.id !== editingBox.id),
      ) || null
    );
  }, [boxes, editingBox, newCode]);

  const hasOpticalEquipmentSelected = useMemo(
    () => newSelectedEquipment.some(isOpticalEquipmentItem),
    [newSelectedEquipment],
  );

  const dynamicPortOptions = useMemo(
    () => getDynamicPortOptions(newCategory, newSelectedEquipment),
    [newCategory, newSelectedEquipment],
  );

  const isRegisterFormDirty = useMemo(() => {
    if (editingBox) {
      const initialNotes =
        editingBox.notes &&
        !editingBox.notes.startsWith("Installed Hardware:") &&
        !editingBox.notes.startsWith("Standard distribution enclosure.")
          ? editingBox.notes.trim()
          : "";
      const initialParent =
        editingBox.parentCode ||
        (mainBoxes.length > 0 ? mainBoxes[0].code : "");
      const equipmentChanged =
        newSelectedEquipment.length !== initialEditEquipment.length ||
        newSelectedEquipment.some(
          (eq, idx) => eq !== initialEditEquipment[idx],
        );

      return (
        newCode.trim().toUpperCase() !== editingBox.code.trim().toUpperCase() ||
        newCategory !== editingBox.category ||
        (newCategory === "SUB_BOX" && newParentCode !== initialParent) ||
        newSiteName.trim() !== (editingBox.siteName || "").trim() ||
        newAddress.trim() !== (editingBox.address || "").trim() ||
        newMountingType !== (editingBox.mountingType || "Utility Pole") ||
        newLatitude.trim() !== String(editingBox.latitude ?? "") ||
        newLongitude.trim() !== String(editingBox.longitude ?? "") ||
        newNotes.trim() !== initialNotes ||
        newPorts !== String(editingBox.totalPorts || 8) ||
        equipmentChanged
      );
    }
    return Boolean(
      newSiteName.trim() ||
        newAddress.trim() ||
        newLatitude.trim() ||
        newLongitude.trim() ||
        newNotes.trim() ||
        newSelectedEquipment.length > 0 ||
        newPorts.trim(),
    );
  }, [
    editingBox,
    initialEditEquipment,
    mainBoxes,
    newAddress,
    newCategory,
    newCode,
    newLatitude,
    newLongitude,
    newMountingType,
    newNotes,
    newParentCode,
    newPorts,
    newSelectedEquipment,
    newSiteName,
  ]);

  if (!visible) return null;

  const maybeAutoMatchParent = (latStr: string, lonStr: string) => {
    if (newCategory !== "SUB_BOX" || hasManuallyPickedParent) return;
    const closest = getClosestMainBox(latStr, lonStr, boxes);
    if (closest) {
      setNewParentCode(closest.box.code);
      setParentAutoMatchedInfo(
        `Auto-matched nearest (${closest.distanceKm.toFixed(2)} km)`,
      );
      clearFormError("parentCode");
    }
  };

  const handleAutoDetectCoordinates = async () => {
    const site = newSiteName.trim();
    const addr = newAddress.trim();

    if (!site && !addr) {
      setGeocodingStatus("Please enter a Site Name or Street Address first");
      return;
    }

    setIsGeocoding(true);
    setGeocodingStatus("Looking up address coordinates...");

    const normalizedAddress = addr
      .replace(/\bbro\b\.?/gi, "Brother")
      .replace(/\bst\b\.?/gi, "Street")
      .replace(/\bave\b\.?/gi, "Avenue")
      .replace(/\brd\b\.?/gi, "Road");

    const searchQueries: string[] = [];
    if (site && addr) {
      searchQueries.push(
        `${site}, ${normalizedAddress}, Iligan City, Philippines`,
      );
    }
    if (site) {
      searchQueries.push(`${site}, Iligan City, Philippines`);
    }
    if (addr) {
      searchQueries.push(`${normalizedAddress}, Iligan City, Philippines`);
    }

    try {
      let matchedResult: { lat: string; lon: string; name: string } | null =
        null;

      for (const query of searchQueries) {
        const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          query,
        )}&viewbox=124.15,8.35,124.40,8.12&bounded=0&countrycodes=ph&limit=1`;

        try {
          const response = await fetch(url, {
            headers: { Accept: "application/json" },
          });
          const data = await response.json();
          if (Array.isArray(data) && data.length > 0) {
            const found = data[0];
            matchedResult = {
              lat: Number(found.lat).toFixed(6),
              lon: Number(found.lon).toFixed(6),
              name:
                found.name ||
                (found.display_name
                  ? found.display_name.split(",")[0]
                  : query.split(",")[0]),
            };
            break;
          }
        } catch {
          // Continue to next query
        }
      }

      if (matchedResult) {
        setNewLatitude(matchedResult.lat);
        setNewLongitude(matchedResult.lon);
        setGeocodingStatus(`Found: ${matchedResult.name}`);
        clearFormError("coordinates");
        maybeAutoMatchParent(matchedResult.lat, matchedResult.lon);
      } else {
        setGeocodingStatus(
          "Location not found — enter GPS coordinates manually or paste a lat, lng pair",
        );
      }
    } catch (err) {
      console.warn("Geocoding lookup error:", err);
      setGeocodingStatus(
        "Lookup unavailable — enter GPS coordinates manually",
      );
    } finally {
      setIsGeocoding(false);
    }
  };

  const handleLatitudeChange = (val: string) => {
    clearFormError("coordinates");
    const parsedPair = parseCoordinatePairInput(val);
    if (parsedPair) {
      setNewLatitude(parsedPair.lat);
      setNewLongitude(parsedPair.lon);
      setGeocodingStatus("Coordinates pasted and separated");
      maybeAutoMatchParent(parsedPair.lat, parsedPair.lon);
      return;
    }
    setNewLatitude(val);
  };

  const handleLongitudeChange = (val: string) => {
    clearFormError("coordinates");
    const parsedPair = parseCoordinatePairInput(val);
    if (parsedPair) {
      setNewLatitude(parsedPair.lat);
      setNewLongitude(parsedPair.lon);
      setGeocodingStatus("Coordinates pasted and separated");
      maybeAutoMatchParent(parsedPair.lat, parsedPair.lon);
      return;
    }
    setNewLongitude(val);
  };

  const handleAddressChange = (text: string) => {
    setNewAddress(text);
    clearFormError("address");
  };

  const syncPortSelectionWithEquipment = (
    updatedEquipment: string[],
    category: "MAIN_BOX" | "SUB_BOX" = newCategory,
  ) => {
    const stillHasOptical = updatedEquipment.some(isOpticalEquipmentItem);
    if (!stillHasOptical) {
      setNewPorts("");
      return;
    }
    clearFormError("equipment");
    const validOptions = getDynamicPortOptions(category, updatedEquipment);
    const validValues = validOptions.map((opt) => opt.value);
    if (!newPorts) {
      const preferred = category === "MAIN_BOX" ? "32" : "16";
      setNewPorts(
        validValues.includes(preferred) ? preferred : validValues[0] || "",
      );
      clearFormError("ports");
    } else if (!validValues.includes(newPorts)) {
      setNewPorts(validValues[0] || "");
    }
  };

  const handleCategoryChange = (cat: "MAIN_BOX" | "SUB_BOX") => {
    setNewCategory(cat);
    if (!editingBox) {
      setNewCode(getNextBoxCode(cat, boxes));
      clearFormError("code");
    }
    setParentAutoMatchedInfo(null);
    syncPortSelectionWithEquipment(newSelectedEquipment, cat);
  };

  const handleApplyStandardKit = () => {
    const kit = STANDARD_BOX_KITS[newCategory];
    setNewSelectedEquipment(kit.equipment);
    if (
      !newPorts ||
      !getDynamicPortOptions(newCategory, kit.equipment).some(
        (o) => o.value === newPorts,
      )
    ) {
      setNewPorts(kit.defaultPorts);
    }
    clearFormError("equipment");
    clearFormError("ports");
  };

  const handleQuickAddPlcSplitter = () => {
    const updated = newSelectedEquipment.includes("PLC Optical Splitter")
      ? newSelectedEquipment
      : ["PLC Optical Splitter", ...newSelectedEquipment];
    setNewSelectedEquipment(updated);
    if (!newPorts) {
      setNewPorts(newCategory === "MAIN_BOX" ? "32" : "16");
    }
    clearFormError("equipment");
    clearFormError("ports");
  };

  const handleToggleEquipment = (eqName: string) => {
    const updated = newSelectedEquipment.includes(eqName)
      ? newSelectedEquipment.filter((item) => item !== eqName)
      : [...newSelectedEquipment, eqName];
    setNewSelectedEquipment(updated);
    syncPortSelectionWithEquipment(updated);
  };

  const handleAddCustomEquipment = () => {
    const entries = customEquipmentInput
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (entries.length === 0) return;
    const additions = entries.filter(
      (item) =>
        !newSelectedEquipment.some(
          (existing) => existing.toLowerCase() === item.toLowerCase(),
        ),
    );
    if (additions.length > 0) {
      const updated = [...newSelectedEquipment, ...additions];
      setNewSelectedEquipment(updated);
      syncPortSelectionWithEquipment(updated);
    }
    setCustomEquipmentInput("");
  };

  const handleRemoveEquipment = (eqName: string) => {
    const updated = newSelectedEquipment.filter((item) => item !== eqName);
    setNewSelectedEquipment(updated);
    syncPortSelectionWithEquipment(updated);
  };

  const handleRequestClose = () => {
    if (isSubmittingBox) return;
    if (isRegisterFormDirty && !confirmDiscardRegister) {
      setConfirmDiscardRegister(true);
      return;
    }
    onClose();
  };

  const handleSubmit = async () => {
    if (isSubmittingBox) return;
    setConfirmDiscardRegister(false);
    setFormSubmitError(null);

    const errors: RegisterFormErrors = {};
    const cleanCode = newCode.trim().toUpperCase();
    const cleanSite = newSiteName.trim();
    const cleanAddress = newAddress.trim();

    if (!cleanCode) {
      errors.code = "Box Code is required (e.g. DB-SB-01).";
    } else if (duplicateBox) {
      errors.code = `Code "${cleanCode}" is already used by ${duplicateBox.siteName || "another box"}.`;
    }

    if (newCategory === "SUB_BOX" && !newParentCode.trim()) {
      errors.parentCode = "Select a Main Feeder Box for this sub-box.";
    }

    if (!cleanSite) {
      errors.siteName = "Site Name is required.";
    }

    if (!cleanAddress) {
      errors.address = "Street Address is required.";
    }

    const parsedLat = parseFloat(newLatitude);
    let parsedLng = parseFloat(newLongitude);
    if (parsedLng >= 20 && parsedLng <= 35) {
      parsedLng += 100;
    }

    if (
      !newLatitude.trim() ||
      !newLongitude.trim() ||
      isNaN(parsedLat) ||
      isNaN(parsedLng)
    ) {
      errors.coordinates =
        "Valid Latitude and Longitude are required. Use Lookup from Address or enter manually.";
    } else if (
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180
    ) {
      errors.coordinates =
        "Coordinates out of WGS84 bounds (Lat: -90 to 90, Lng: -180 to 180).";
    }

    if (!hasOpticalEquipmentSelected) {
      errors.equipment =
        "Select at least one optical fiber item (e.g. PLC/FBT Splitter) to configure ports.";
    }

    const targetTotalPorts = parseInt(newPorts, 10);
    if (!newPorts.trim() || isNaN(targetTotalPorts) || targetTotalPorts <= 0) {
      errors.ports = "Choose a total port capacity.";
    } else if (editingBox && editingBox.clients.length > 0) {
      const highestOccupiedPort = Math.max(
        0,
        ...editingBox.clients.map((c) => extractPortNumber(c.port)),
      );
      if (targetTotalPorts < highestOccupiedPort) {
        errors.ports = `Cannot reduce below ${highestOccupiedPort} ports (Port ${highestOccupiedPort} is occupied).`;
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors({});

    // Preserve existing equipment IDs and statuses (e.g., FAULTY/SPARE) when editing
    const existingEquipmentMap = new Map(
      (editingBox?.equipment || []).map((eq) => [
        eq.name.trim().toLowerCase(),
        eq,
      ]),
    );

    const constructedEquipment =
      newSelectedEquipment.length > 0
        ? newSelectedEquipment.map((eqName, idx) => {
            const matchedCatalog = STANDARD_HARDWARE_CATALOG.find(
              (c) => c.name === eqName,
            );
            const existing = existingEquipmentMap.get(
              eqName.trim().toLowerCase(),
            );
            return {
              id: existing?.id || `eq-${Date.now()}-${idx}`,
              catalogId: existing?.catalogId || matchedCatalog?.id,
              name: eqName,
              type: existing?.type || matchedCatalog?.type || "Equipment",
              status: existing?.status || ("OPERATIONAL" as const),
            };
          })
        : [];

    const trimmedNotes = newNotes.trim();
    const resolvedNotes = trimmedNotes
      ? trimmedNotes
      : newSelectedEquipment.length > 0
        ? `Installed Hardware: ${newSelectedEquipment.join(", ")}`
        : "Standard distribution enclosure. QR tag pending physical dispatch.";

    const payload = {
      code: cleanCode,
      category: newCategory,
      parentCode: newCategory === "SUB_BOX" ? newParentCode : null,
      siteName: cleanSite,
      address: cleanAddress,
      mountingType: newMountingType,
      poleNumber: editingBox?.poleNumber || null,
      latitude: parsedLat,
      longitude: parsedLng,
      status: editingBox ? editingBox.status : "NEEDS_TAG",
      totalPorts: targetTotalPorts,
      notes: resolvedNotes,
      equipment: constructedEquipment,
      clients: editingBox ? editingBox.clients : [],
    };

    setIsSubmittingBox(true);

    if (editingBox) {
      try {
        const res = await boxService.update(editingBox.id, payload);
        if (res.success) {
          const updatedBox: DistributionBox = {
            ...editingBox,
            code: payload.code,
            category: payload.category,
            parentCode:
              payload.category === "SUB_BOX"
                ? payload.parentCode || undefined
                : undefined,
            siteName: payload.siteName,
            address: payload.address,
            mountingType: payload.mountingType,
            poleNumber: editingBox.poleNumber || "",
            latitude: payload.latitude,
            longitude: payload.longitude,
            totalPorts: payload.totalPorts,
            equipment: constructedEquipment,
            notes: payload.notes,
            qrToken:
              res.box?.qrToken || res.box?.qr_token || editingBox.qrToken,
          };
          onSaved(updatedBox, true);
        } else {
          setFormSubmitError(
            res.message || "Failed to update distribution box.",
          );
        }
      } catch (err: any) {
        setFormSubmitError(err.message || "Failed to update distribution box.");
      } finally {
        setIsSubmittingBox(false);
      }
      return;
    }

    try {
      const res = await boxService.create(payload);
      if (res.success && res.box) {
        const savedBox: DistributionBox = {
          id: res.box.id,
          code: res.box.code,
          category: res.box.category,
          parentCode: res.box.parentCode || res.box.parent_code,
          siteName: res.box.siteName || res.box.site_name,
          address: res.box.address,
          mountingType:
            res.box.mountingType || res.box.mounting_type || "Utility Pole",
          poleNumber: res.box.poleNumber || res.box.pole_number || "",
          latitude: Number(res.box.latitude) || parsedLat,
          longitude: Number(res.box.longitude) || parsedLng,
          status: res.box.status || "NEEDS_TAG",
          totalPorts:
            res.box.totalPorts || res.box.total_ports || targetTotalPorts,
          activePorts: 0,
          equipment: constructedEquipment,
          clients: [],
          qrToken:
            res.box.qrToken ||
            res.box.qr_token ||
            `ScanOps-Box-${res.box.code}`,
          lastScanned: "Never (New Registration)",
          notes: res.box.notes || resolvedNotes,
        };
        onSaved(savedBox, false);
      } else {
        setFormSubmitError(res.message || "Failed to register box.");
      }
    } catch (err: any) {
      setFormSubmitError(err.message || "Failed to register box.");
    } finally {
      setIsSubmittingBox(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent={true}
      onRequestClose={handleRequestClose}
    >
      <View className="flex-1 bg-black/60 items-center justify-center p-3 md:p-5">
        <View
          className="bg-white rounded-3xl w-full shadow-2xl border border-slate-200/80 overflow-hidden"
          style={{
            maxWidth: isWideModal ? 920 : 540,
            maxHeight: "92%",
          }}
        >
          {/* Modal Header */}
          <View className="flex-row items-center justify-between px-5 md:px-6 py-4 border-b border-slate-100 bg-white">
            <View className="flex-row items-center flex-1 mr-3">
              <View className="w-9 h-9 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-3">
                <Ionicons
                  name={editingBox ? "create-outline" : "add-circle"}
                  size={20}
                  color="#4d6029"
                />
              </View>
              <View className="flex-1">
                <Text className="text-base font-poppins-bold text-[#0f172a]">
                  {editingBox
                    ? `Edit Distribution Box (${editingBox.code})`
                    : "Register New Distribution Box"}
                </Text>
                <Text className="text-[11px] font-poppins text-[#64748b]">
                  {editingBox
                    ? "Update enclosure details, coordinates, hardware, or port capacity."
                    : "Configure identity, location, and optical hardware to generate a QR tag."}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleRequestClose}
              disabled={isSubmittingBox}
              className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200"
              accessibilityLabel="Close modal"
            >
              <Ionicons name="close" size={18} color="#475569" />
            </TouchableOpacity>
          </View>

          {/* Form Body */}
          <ScrollView
            showsVerticalScrollIndicator={true}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: isWideModal ? 24 : 18,
              paddingVertical: 18,
            }}
          >
            <View
              className={
                isWideModal
                  ? "flex-row items-start gap-6"
                  : "flex-col gap-5"
              }
            >
              {/* LEFT COLUMN: IDENTITY, LOCATION & MOUNTING */}
              <View
                className={isWideModal ? "flex-1" : "w-full"}
                style={{ zIndex: isParentDropdownOpen ? 50 : 2 }}
              >
                {/* Section 1 Header */}
                <View className="flex-row items-center mb-3">
                  <View className="w-5 h-5 rounded-full bg-[#4d6029]/10 items-center justify-center mr-2">
                    <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                      1
                    </Text>
                  </View>
                  <Text className="text-[11px] font-poppins-bold uppercase tracking-wider text-[#64748b]">
                    Identity & Classification
                  </Text>
                </View>

                {/* Category Picker */}
                <View>
                  <Text className="text-xs font-poppins-semibold text-[#334155] mb-1.5">
                    Box Classification <Text className="text-rose-500">*</Text>
                  </Text>
                  <View className="flex-row gap-2">
                    <TouchableOpacity
                      onPress={() => handleCategoryChange("MAIN_BOX")}
                      className={`flex-1 py-2.5 px-3 rounded-xl border flex-row items-center justify-center ${
                        newCategory === "MAIN_BOX"
                          ? "bg-[#4d6029] border-[#4d6029]"
                          : "bg-slate-50 border-slate-200"
                      }`}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="layers-outline"
                        size={14}
                        color={
                          newCategory === "MAIN_BOX" ? "#ffffff" : "#64748b"
                        }
                      />
                      <Text
                        className={`text-xs font-poppins-bold ml-1.5 ${
                          newCategory === "MAIN_BOX"
                            ? "text-white"
                            : "text-[#475569]"
                        }`}
                      >
                        Main Box
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleCategoryChange("SUB_BOX")}
                      className={`flex-1 py-2.5 px-3 rounded-xl border flex-row items-center justify-center ${
                        newCategory === "SUB_BOX"
                          ? "bg-[#4d6029] border-[#4d6029]"
                          : "bg-slate-50 border-slate-200"
                      }`}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="git-branch-outline"
                        size={14}
                        color={
                          newCategory === "SUB_BOX" ? "#ffffff" : "#64748b"
                        }
                      />
                      <Text
                        className={`text-xs font-poppins-bold ml-1.5 ${
                          newCategory === "SUB_BOX"
                            ? "text-white"
                            : "text-[#475569]"
                        }`}
                      >
                        Sub-Box
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Box Code & Parent Feeder */}
                <View
                  className="flex-row gap-2.5 mt-3"
                  style={{
                    zIndex: isParentDropdownOpen ? 100 : 1,
                  }}
                >
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-semibold text-[#334155] mb-1">
                      Box Code <Text className="text-rose-500">*</Text>
                    </Text>
                    <View
                      className={`flex-row items-center bg-slate-50 border rounded-xl px-3 py-2 ${
                        formErrors.code || duplicateBox
                          ? "border-rose-400 bg-rose-50/40"
                          : "border-slate-200"
                      }`}
                    >
                      <TextInput
                        placeholder="e.g. DB-SB-07"
                        placeholderTextColor="#94a3b8"
                        value={newCode}
                        autoCapitalize="characters"
                        onChangeText={(val) => {
                          setNewCode(val.toUpperCase());
                          clearFormError("code");
                        }}
                        className="flex-1 text-xs font-poppins-bold text-[#0f172a]"
                      />
                      <TouchableOpacity
                        onPress={() => {
                          setNewCode(getNextBoxCode(newCategory, boxes));
                          clearFormError("code");
                        }}
                        className="p-1 rounded-md bg-white border border-slate-200 ml-1.5"
                        accessibilityLabel="Generate next sequential box code"
                      >
                        <Ionicons name="refresh" size={13} color="#4d6029" />
                      </TouchableOpacity>
                    </View>
                    {formErrors.code ? (
                      <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                        {formErrors.code}
                      </Text>
                    ) : duplicateBox ? (
                      <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                        Code already in use by{" "}
                        {duplicateBox.siteName || "another box"}
                      </Text>
                    ) : editingBox &&
                      newCode.trim().toUpperCase() !==
                        editingBox.code.trim().toUpperCase() ? (
                      <Text className="text-[10px] font-poppins-medium text-amber-700 mt-1">
                        Changing code requires reprinting its QR sticker.
                      </Text>
                    ) : null}
                  </View>

                  {newCategory === "SUB_BOX" && (
                    <View className="flex-1">
                      <View className="flex-row items-center justify-between mb-1">
                        <Text className="text-xs font-poppins-semibold text-[#334155]">
                          Feeder Parent{" "}
                          <Text className="text-rose-500">*</Text>
                        </Text>
                      </View>
                      <View
                        className="relative"
                        style={{
                          zIndex: isParentDropdownOpen ? 100 : 1,
                        }}
                      >
                        <TouchableOpacity
                          onPress={() =>
                            setIsParentDropdownOpen(!isParentDropdownOpen)
                          }
                          className={`bg-slate-50 border rounded-xl px-3 py-2.5 flex-row items-center justify-between ${
                            formErrors.parentCode
                              ? "border-rose-400 bg-rose-50/40"
                              : "border-slate-200"
                          }`}
                          activeOpacity={0.8}
                        >
                          <Text
                            className={`text-xs ${
                              newParentCode
                                ? "font-poppins-bold text-[#0f172a]"
                                : "font-poppins-medium text-[#94a3b8]"
                            }`}
                            numberOfLines={1}
                          >
                            {newParentCode || "Select Main Box"}
                          </Text>
                          <Ionicons
                            name={
                              isParentDropdownOpen
                                ? "chevron-up"
                                : "chevron-down"
                            }
                            size={14}
                            color="#64748b"
                          />
                        </TouchableOpacity>

                        {parentAutoMatchedInfo && !formErrors.parentCode && (
                          <Text
                            className="text-[10px] font-poppins-medium text-[#4d6029] mt-1"
                            numberOfLines={1}
                          >
                            {parentAutoMatchedInfo}
                          </Text>
                        )}
                        {formErrors.parentCode && (
                          <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                            {formErrors.parentCode}
                          </Text>
                        )}

                        {/* Floating Absolute Overlay Dropdown Menu */}
                        {isParentDropdownOpen && (
                          <View
                            className="bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
                            style={{
                              position: "absolute",
                              top: "100%",
                              left: 0,
                              right: 0,
                              marginTop: 6,
                              zIndex: 9999,
                              elevation: 50,
                              shadowColor: "#0f172a",
                              shadowOffset: { width: 0, height: 10 },
                              shadowOpacity: 0.25,
                              shadowRadius: 20,
                            }}
                          >
                            {mainBoxes.length === 0 ? (
                              <View className="p-3">
                                <Text className="text-xs font-poppins text-[#94a3b8] text-center">
                                  No Main Distribution Boxes registered yet.
                                </Text>
                              </View>
                            ) : (
                              mainBoxes.map((mb) => {
                                const isSelected = newParentCode === mb.code;
                                return (
                                  <TouchableOpacity
                                    key={mb.id}
                                    onPress={() => {
                                      setNewParentCode(mb.code);
                                      setHasManuallyPickedParent(true);
                                      setParentAutoMatchedInfo(null);
                                      clearFormError("parentCode");
                                      setIsParentDropdownOpen(false);
                                    }}
                                    className="px-3 py-2.5 flex-row items-center border-b border-slate-100 last:border-b-0 hover:bg-slate-50"
                                  >
                                    <View
                                      className={`w-4 h-4 rounded-full border mr-2.5 items-center justify-center ${
                                        isSelected
                                          ? "border-[#4d6029]"
                                          : "border-slate-300 bg-white"
                                      }`}
                                    >
                                      {isSelected && (
                                        <View className="w-2 h-2 rounded-full bg-[#4d6029]" />
                                      )}
                                    </View>

                                    <View className="flex-1">
                                      <View className="flex-row items-center">
                                        <Text className="text-xs font-poppins-bold text-[#0f172a]">
                                          {mb.code}
                                        </Text>
                                        <View className="ml-1.5 px-1.5 py-0.5 rounded-md bg-[#4d6029]/10 border border-[#4d6029]/30">
                                          <Text className="text-[8px] font-poppins-bold text-[#4d6029]">
                                            MAIN
                                          </Text>
                                        </View>
                                      </View>
                                      <Text
                                        className="text-[10px] font-poppins text-[#64748b] mt-0.5"
                                        numberOfLines={1}
                                      >
                                        {mb.siteName ||
                                          mb.address ||
                                          "Main Feeder Node"}
                                      </Text>
                                    </View>
                                  </TouchableOpacity>
                                );
                              })
                            )}
                          </View>
                        )}
                      </View>
                    </View>
                  )}
                </View>

                {/* Section 2 Header */}
                <View className="flex-row items-center mt-5 mb-3 pt-4 border-t border-slate-100">
                  <View className="w-5 h-5 rounded-full bg-[#4d6029]/10 items-center justify-center mr-2">
                    <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                      2
                    </Text>
                  </View>
                  <Text className="text-[11px] font-poppins-bold uppercase tracking-wider text-[#64748b]">
                    Site Location & Mounting
                  </Text>
                </View>

                {/* Site Name */}
                <View>
                  <Text className="text-xs font-poppins-semibold text-[#334155] mb-1">
                    Site Location / Site Name{" "}
                    <Text className="text-rose-500">*</Text>
                  </Text>
                  <TextInput
                    placeholder="e.g. Suarez Terminal Secondary Node"
                    placeholderTextColor="#94a3b8"
                    value={newSiteName}
                    onChangeText={(val) => {
                      setNewSiteName(val);
                      clearFormError("siteName");
                    }}
                    className={`bg-slate-50 border rounded-xl px-3 py-2.5 text-xs font-poppins-medium text-[#0f172a] ${
                      formErrors.siteName
                        ? "border-rose-400 bg-rose-50/40"
                        : "border-slate-200"
                    }`}
                  />
                  {formErrors.siteName && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {formErrors.siteName}
                    </Text>
                  )}
                </View>

                {/* Address */}
                <View className="mt-3">
                  <Text className="text-xs font-poppins-semibold text-[#334155] mb-1">
                    Street Address <Text className="text-rose-500">*</Text>
                  </Text>
                  <TextInput
                    placeholder="e.g. National Highway, Suarez, Iligan City"
                    placeholderTextColor="#94a3b8"
                    value={newAddress}
                    onChangeText={handleAddressChange}
                    className={`bg-slate-50 border rounded-xl px-3 py-2.5 text-xs font-poppins-medium text-[#0f172a] ${
                      formErrors.address
                        ? "border-rose-400 bg-rose-50/40"
                        : "border-slate-200"
                    }`}
                  />
                  {formErrors.address && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {formErrors.address}
                    </Text>
                  )}
                </View>

                {/* Mounting Type Selector */}
                <View className="mt-3">
                  <Text className="text-xs font-poppins-semibold text-[#334155] mb-1.5">
                    Mounting Type
                  </Text>
                  <View className="flex-row gap-2">
                    {[
                      {
                        id: "Utility Pole",
                        label: "Utility Pole",
                        icon: "git-commit-outline",
                      },
                      {
                        id: "Wall Mount",
                        label: "Wall Mount",
                        icon: "business-outline",
                      },
                      {
                        id: "Cabinet",
                        label: "Cabinet / Ground",
                        icon: "cube-outline",
                      },
                    ].map((m) => {
                      const isSelected = newMountingType === m.id;
                      return (
                        <TouchableOpacity
                          key={m.id}
                          onPress={() =>
                            setNewMountingType(
                              m.id as
                                | "Utility Pole"
                                | "Wall Mount"
                                | "Cabinet",
                            )
                          }
                          className={`flex-1 py-2 px-2 rounded-xl border flex-row items-center justify-center ${
                            isSelected
                              ? "bg-[#4d6029] border-[#4d6029]"
                              : "bg-slate-50 border-slate-200"
                          }`}
                          activeOpacity={0.7}
                        >
                          <Ionicons
                            name={m.icon as any}
                            size={13}
                            color={isSelected ? "#ffffff" : "#64748b"}
                          />
                          <Text
                            className={`text-[11px] ml-1 ${
                              isSelected
                                ? "text-white font-poppins-bold"
                                : "text-[#475569] font-poppins-medium"
                            }`}
                            numberOfLines={1}
                          >
                            {m.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* GPS Field Geolocation Coordinates */}
                <View
                  className={`mt-3 bg-slate-50 border rounded-2xl p-3 ${
                    formErrors.coordinates
                      ? "border-rose-400 bg-rose-50/30"
                      : "border-slate-200/90"
                  }`}
                >
                  <View className="flex-row items-center justify-between mb-2">
                    <View className="flex-row items-center">
                      <Ionicons
                        name="navigate-outline"
                        size={14}
                        color="#4d6029"
                      />
                      <Text className="text-xs font-poppins-semibold text-[#334155] ml-1.5">
                        GPS Coordinates{" "}
                        <Text className="text-rose-500">*</Text>
                      </Text>
                    </View>
                    <View className="flex-row items-center">
                      <TouchableOpacity
                        onPress={handleAutoDetectCoordinates}
                        disabled={isGeocoding}
                        className="bg-[#4d6029]/10 hover:bg-[#4d6029]/20 border border-[#4d6029]/30 px-2.5 py-1 rounded-lg flex-row items-center mr-2"
                        activeOpacity={0.7}
                        accessibilityLabel="Lookup GPS coordinates from site name and street address"
                      >
                        {isGeocoding ? (
                          <ActivityIndicator
                            size="small"
                            color="#4d6029"
                            style={{ transform: [{ scale: 0.7 }] }}
                          />
                        ) : (
                          <Ionicons name="search" size={11} color="#4d6029" />
                        )}
                        <Text className="text-[10px] font-poppins-bold text-[#4d6029] ml-1">
                          {isGeocoding
                            ? "Looking up..."
                            : "Lookup from Address"}
                        </Text>
                      </TouchableOpacity>
                      <Text className="text-[10px] font-poppins text-slate-500">
                        WGS84
                      </Text>
                    </View>
                  </View>

                  {geocodingStatus && (
                    <View className="flex-row items-center mb-2 px-1">
                      <Ionicons
                        name={
                          geocodingStatus.startsWith("Found:") ||
                          geocodingStatus.startsWith("Coordinates pasted")
                            ? "checkmark-circle"
                            : "information-circle-outline"
                        }
                        size={12}
                        color={
                          geocodingStatus.startsWith("Found:") ||
                          geocodingStatus.startsWith("Coordinates pasted")
                            ? "#16a34a"
                            : geocodingStatus.includes("not found")
                              ? "#d97706"
                              : "#64748b"
                        }
                      />
                      <Text
                        className={`text-[10px] font-poppins ml-1 flex-1 ${
                          geocodingStatus.startsWith("Found:") ||
                          geocodingStatus.startsWith("Coordinates pasted")
                            ? "text-emerald-700 font-poppins-medium"
                            : geocodingStatus.includes("not found")
                              ? "text-amber-700 font-poppins-medium"
                              : "text-[#64748b]"
                        }`}
                        numberOfLines={2}
                      >
                        {geocodingStatus}
                      </Text>
                    </View>
                  )}

                  <View className="flex-row gap-2">
                    <View className="flex-1">
                      <Text className="text-[10px] font-poppins-medium text-[#64748b] mb-1">
                        Latitude (°N)
                      </Text>
                      <TextInput
                        placeholder="e.g. 8.225210"
                        placeholderTextColor="#94a3b8"
                        value={newLatitude}
                        onChangeText={handleLatitudeChange}
                        keyboardType="numeric"
                        className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-poppins-medium text-[#0f172a]"
                      />
                    </View>
                    <View className="flex-1">
                      <Text className="text-[10px] font-poppins-medium text-[#64748b] mb-1">
                        Longitude (°E)
                      </Text>
                      <TextInput
                        placeholder="e.g. 124.239519"
                        placeholderTextColor="#94a3b8"
                        value={newLongitude}
                        onChangeText={handleLongitudeChange}
                        keyboardType="numeric"
                        className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-poppins-medium text-[#0f172a]"
                      />
                    </View>
                  </View>
                  <Text className="text-[10px] font-poppins text-[#94a3b8] mt-1.5">
                    Tip: Paste a &quot;lat, lng&quot; pair or Google Maps link
                    into either field.
                  </Text>
                  {formErrors.coordinates && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {formErrors.coordinates}
                    </Text>
                  )}
                </View>

                {/* Optional Deployment Notes / Landmark */}
                <View className="mt-3">
                  <View className="flex-row items-center justify-between mb-1">
                    <Text className="text-xs font-poppins-semibold text-[#334155]">
                      Field Landmark / Deployment Notes
                    </Text>
                    <Text className="text-[10px] font-poppins text-[#94a3b8]">
                      Optional
                    </Text>
                  </View>
                  <TextInput
                    placeholder={
                      newMountingType === "Utility Pole"
                        ? "e.g. Pole #42, 2nd post from corner beside bakery"
                        : "e.g. Ground floor electrical room, padlock #4"
                    }
                    placeholderTextColor="#94a3b8"
                    value={newNotes}
                    onChangeText={setNewNotes}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-poppins-medium text-[#0f172a]"
                  />
                </View>
              </View>

              {/* RIGHT COLUMN: HARDWARE EQUIPMENT & PORT CAPACITY */}
              <View
                className={
                  isWideModal
                    ? "flex-1 pl-6 border-l border-slate-100"
                    : "w-full pt-4 border-t border-slate-100"
                }
              >
                {/* Section 3 Header + Quick Kit Button */}
                <View className="flex-row items-center justify-between mb-3">
                  <View className="flex-row items-center">
                    <View className="w-5 h-5 rounded-full bg-[#4d6029]/10 items-center justify-center mr-2">
                      <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                        3
                      </Text>
                    </View>
                    <Text className="text-[11px] font-poppins-bold uppercase tracking-wider text-[#64748b]">
                      Hardware & Port Capacity
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={handleApplyStandardKit}
                    className="bg-[#4d6029]/10 hover:bg-[#4d6029]/20 border border-[#4d6029]/30 px-2.5 py-1 rounded-lg flex-row items-center"
                    activeOpacity={0.75}
                  >
                    <Ionicons
                      name="sparkles-outline"
                      size={11}
                      color="#4d6029"
                    />
                    <Text className="text-[10px] font-poppins-bold text-[#4d6029] ml-1">
                      Apply Standard Kit
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Hardware Equipment Multi-Select Section */}
                <View>
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="text-xs font-poppins-semibold text-[#334155]">
                      Hardware Equipment{" "}
                      <Text className="text-rose-500">*</Text>
                    </Text>
                    {newSelectedEquipment.length > 0 && (
                      <View className="bg-[#AEAC78]/25 border border-[#AEAC78]/80 px-2 py-0.5 rounded-md">
                        <Text className="text-[10px] font-poppins-bold text-[#2d3416]">
                          {newSelectedEquipment.length} item
                          {newSelectedEquipment.length === 1 ? "" : "s"}{" "}
                          assigned
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Catalog Toggle Trigger Button */}
                  <TouchableOpacity
                    onPress={() =>
                      setIsEquipmentDropdownOpen(!isEquipmentDropdownOpen)
                    }
                    className={`bg-slate-50 border rounded-xl px-3.5 py-2.5 flex-row items-center justify-between ${
                      formErrors.equipment
                        ? "border-rose-400 bg-rose-50/40"
                        : "border-slate-200"
                    }`}
                    activeOpacity={0.8}
                  >
                    <View className="flex-row items-center flex-1 mr-2">
                      <MaterialCommunityIcons
                        name="chip"
                        size={16}
                        color="#4d6029"
                      />
                      <Text className="text-xs font-poppins-medium text-[#0f172a] ml-2">
                        {isEquipmentDropdownOpen
                          ? "Hide Equipment Catalog"
                          : "+ Select / Add Equipment from Catalog"}
                      </Text>
                    </View>
                    <Ionicons
                      name={
                        isEquipmentDropdownOpen ? "chevron-up" : "chevron-down"
                      }
                      size={16}
                      color="#64748b"
                    />
                  </TouchableOpacity>
                  {formErrors.equipment && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {formErrors.equipment}
                    </Text>
                  )}

                  {/* Expanded Catalog Panel */}
                  {isEquipmentDropdownOpen && (
                    <View className="mt-2 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        className="mb-2.5"
                        contentContainerStyle={{
                          flexDirection: "row",
                          gap: 6,
                          alignItems: "center",
                          paddingVertical: 2,
                        }}
                      >
                        {[
                          "ALL",
                          "Optical Equipment",
                          "Circuit / Internal Management",
                          "Distribution Hardware",
                          "Protection Hardware",
                        ].map((cat) => (
                          <TouchableOpacity
                            key={cat}
                            onPress={() => setEquipmentCatalogFilter(cat)}
                            className={`px-2.5 py-1 rounded-xl border ${
                              equipmentCatalogFilter === cat
                                ? "bg-[#4d6029] border-[#4d6029]"
                                : "bg-white border-slate-200"
                            }`}
                            activeOpacity={0.7}
                          >
                            <Text
                              className={`text-[11px] ${
                                equipmentCatalogFilter === cat
                                  ? "text-white font-poppins-bold"
                                  : "text-[#64748b] font-poppins-medium"
                              }`}
                            >
                              {cat === "ALL"
                                ? "All"
                                : cat === "Optical Equipment"
                                  ? "Optical"
                                  : cat === "Circuit / Internal Management"
                                    ? "Circuit"
                                    : cat === "Distribution Hardware"
                                      ? "Distribution"
                                      : "Protection"}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>

                      <ScrollView
                        className="max-h-48"
                        contentContainerStyle={{ paddingVertical: 2 }}
                        showsVerticalScrollIndicator={true}
                        nestedScrollEnabled={true}
                      >
                        {STANDARD_HARDWARE_CATALOG.filter(
                          (item) =>
                            equipmentCatalogFilter === "ALL" ||
                            item.category === equipmentCatalogFilter,
                        ).map((item) => {
                          const isSelected = newSelectedEquipment.includes(
                            item.name,
                          );
                          return (
                            <TouchableOpacity
                              key={item.id}
                              onPress={() => handleToggleEquipment(item.name)}
                              className="flex-row items-center justify-between p-2 rounded-xl border border-slate-200/80 mb-1.5 bg-white hover:bg-slate-50"
                              activeOpacity={0.7}
                            >
                              <View className="flex-row items-center flex-1 mr-2">
                                <View
                                  className={`w-4 h-4 rounded border mr-2.5 items-center justify-center ${
                                    isSelected
                                      ? "bg-[#4d6029] border-[#4d6029]"
                                      : "border-slate-300 bg-white"
                                  }`}
                                >
                                  {isSelected && (
                                    <Ionicons
                                      name="checkmark"
                                      size={11}
                                      color="#ffffff"
                                    />
                                  )}
                                </View>
                                <Text
                                  className={`text-xs flex-1 ${
                                    isSelected
                                      ? "font-poppins-bold text-[#0f172a]"
                                      : "font-poppins-medium text-[#1e293b]"
                                  }`}
                                >
                                  {item.name}
                                </Text>
                              </View>
                              <View className="bg-slate-100 px-2 py-0.5 rounded">
                                <Text className="text-[9px] font-poppins text-[#64748b]">
                                  {item.category === "Optical Equipment"
                                    ? "Optical"
                                    : item.category ===
                                        "Circuit / Internal Management"
                                      ? "Circuit"
                                      : item.category ===
                                          "Distribution Hardware"
                                        ? "Distribution"
                                        : "Protection"}
                                </Text>
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  )}

                  {/* Assigned Hardware Auto-Wrapping Chips */}
                  <View className="mt-2.5">
                    <View className="flex-row items-center justify-between mb-1.5">
                      <Text className="text-[11px] font-poppins-semibold text-[#64748b]">
                        Assigned Hardware
                      </Text>
                      {newSelectedEquipment.length > 0 && (
                        <TouchableOpacity
                          onPress={() => {
                            setNewSelectedEquipment([]);
                            setNewPorts("");
                          }}
                        >
                          <Text className="text-[10px] font-poppins-semibold text-slate-400 hover:text-rose-500">
                            Clear all
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {newSelectedEquipment.length === 0 ? (
                      <View className="py-3 px-4 bg-[#f8fafc] border border-dashed border-slate-300 rounded-2xl items-center justify-center">
                        <Text className="text-[11px] font-poppins text-[#94a3b8] text-center">
                          No hardware assigned yet. Use &quot;Apply Standard
                          Kit&quot; or pick from the catalog above.
                        </Text>
                      </View>
                    ) : (
                      <View className="flex-row flex-wrap gap-1.5">
                        {newSelectedEquipment.map((eqName, idx) => (
                          <View
                            key={`${eqName}-${idx}`}
                            className="bg-[#AEAC78]/25 border border-[#AEAC78]/80 rounded-xl px-2.5 py-1.5 flex-row items-center max-w-full"
                          >
                            <Ionicons
                              name="checkmark-circle"
                              size={12}
                              color="#4d6029"
                            />
                            <Text
                              className="text-[11px] font-poppins-semibold text-[#1e293b] mx-1.5 shrink"
                              numberOfLines={1}
                            >
                              {eqName}
                            </Text>
                            <TouchableOpacity
                              onPress={() => handleRemoveEquipment(eqName)}
                              className="w-4 h-4 rounded-full bg-[#AEAC78]/50 hover:bg-[#AEAC78]/80 items-center justify-center"
                              accessibilityLabel={`Remove ${eqName}`}
                            >
                              <Ionicons
                                name="close"
                                size={10}
                                color="#2d3416"
                              />
                            </TouchableOpacity>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>

                  {/* Custom Hardware Write-In Row */}
                  <View className="mt-2.5">
                    <Text className="text-[11px] font-poppins-semibold text-[#64748b] mb-1">
                      + Add Custom / Unlisted Hardware
                    </Text>
                    <View className="flex-row items-center gap-2">
                      <TextInput
                        placeholder="e.g. Solar Inverter, Optical Splicer"
                        placeholderTextColor="#94a3b8"
                        value={customEquipmentInput}
                        onChangeText={setCustomEquipmentInput}
                        onSubmitEditing={handleAddCustomEquipment}
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-poppins-medium text-[#0f172a]"
                      />
                      <TouchableOpacity
                        onPress={handleAddCustomEquipment}
                        className={`px-3.5 py-2 rounded-xl flex-row items-center border ${
                          customEquipmentInput.trim()
                            ? "bg-[#4d6029] border-[#4d6029]"
                            : "bg-slate-100 border-slate-200"
                        }`}
                        disabled={!customEquipmentInput.trim()}
                        activeOpacity={0.8}
                      >
                        <Ionicons
                          name="add"
                          size={14}
                          color={
                            customEquipmentInput.trim() ? "#ffffff" : "#94a3b8"
                          }
                        />
                        <Text
                          className={`text-xs font-poppins-bold ml-1 ${
                            customEquipmentInput.trim()
                              ? "text-white"
                              : "text-slate-400"
                          }`}
                        >
                          Add
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>

                {/* ALWAYS-VISIBLE Port Capacity Section */}
                <View
                  className={`mt-4 p-3.5 rounded-2xl border ${
                    formErrors.ports
                      ? "border-rose-400 bg-rose-50/30"
                      : "border-slate-200/90 bg-slate-50/70"
                  }`}
                >
                  <View className="flex-row items-center justify-between mb-2">
                    <Text className="text-xs font-poppins-semibold text-[#334155]">
                      Total Optical / Terminal Ports{" "}
                      <Text className="text-rose-500">*</Text>
                    </Text>
                    {hasOpticalEquipmentSelected && (
                      <View className="bg-[#4d6029]/10 border border-[#4d6029]/30 px-2 py-0.5 rounded-md">
                        <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                          {newSelectedEquipment.includes(
                            "FBT Optical Splitter",
                          ) &&
                          !newSelectedEquipment.includes(
                            "PLC Optical Splitter",
                          )
                            ? "FBT Splitter"
                            : newSelectedEquipment.includes(
                                  "PLC Optical Splitter",
                                ) &&
                                !newSelectedEquipment.includes(
                                  "FBT Optical Splitter",
                                )
                              ? "PLC Splitter"
                              : "Optical Active"}
                        </Text>
                      </View>
                    )}
                  </View>

                  {!hasOpticalEquipmentSelected ? (
                    <View className="bg-white border border-dashed border-slate-300 rounded-xl p-3 flex-row items-center justify-between gap-2">
                      <Text className="text-[11px] font-poppins text-[#64748b] flex-1">
                        Select an optical splitter or fiber item above to unlock
                        port capacity options.
                      </Text>
                      <TouchableOpacity
                        onPress={handleQuickAddPlcSplitter}
                        className="bg-[#4d6029] px-2.5 py-1.5 rounded-lg"
                        activeOpacity={0.8}
                      >
                        <Text className="text-[10px] font-poppins-bold text-white">
                          + Add PLC Splitter
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View className="flex-row flex-wrap gap-2">
                      {dynamicPortOptions.map((opt) => {
                        const isSelected = newPorts === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            onPress={() => {
                              setNewPorts(opt.value);
                              clearFormError("ports");
                            }}
                            className={`px-3 py-2 rounded-xl border flex-row items-center ${
                              isSelected
                                ? "bg-[#4d6029] border-[#4d6029]"
                                : "bg-white border-slate-200 hover:bg-slate-50"
                            }`}
                            activeOpacity={0.75}
                          >
                            <Ionicons
                              name={
                                isSelected
                                  ? "checkmark-circle"
                                  : "ellipse-outline"
                              }
                              size={13}
                              color={isSelected ? "#ffffff" : "#94a3b8"}
                            />
                            <Text
                              className={`text-xs ml-1.5 ${
                                isSelected
                                  ? "text-white font-poppins-bold"
                                  : "text-[#1e293b] font-poppins-medium"
                              }`}
                            >
                              {opt.value} Ports
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                  {formErrors.ports && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1.5">
                      {formErrors.ports}
                    </Text>
                  )}
                </View>

                {/* Compact Live Registration Summary */}
                <View className="mt-4 p-3 rounded-2xl bg-[#4d6029]/[0.04] border border-[#4d6029]/15">
                  <Text className="text-[10px] font-poppins-bold uppercase tracking-wider text-[#4d6029] mb-1.5">
                    Box Preview
                  </Text>
                  <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
                    <Text className="text-[11px] font-poppins-bold text-[#0f172a]">
                      {newCode.trim().toUpperCase() || "No Code"}
                    </Text>
                    <Text className="text-[11px] font-poppins text-[#64748b]">
                      {newCategory === "MAIN_BOX"
                        ? "Main Feeder"
                        : `Sub-Box · ${newParentCode || "No Feeder"}`}
                    </Text>
                    <Text className="text-[11px] font-poppins text-[#64748b]">
                      {newPorts ? `${newPorts} Ports` : "Ports unset"}
                    </Text>
                    <Text className="text-[11px] font-poppins text-[#64748b]">
                      {newMountingType}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </ScrollView>

          {/* Footer: Inline Errors / Discard Prompt / Action Buttons */}
          <View className="px-5 md:px-6 py-3.5 border-t border-slate-100 bg-slate-50/70">
            {(formSubmitError || Object.keys(formErrors).length > 0) && (
              <View className="mb-3 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 flex-row items-center">
                <Ionicons name="alert-circle" size={15} color="#dc2626" />
                <Text className="text-xs font-poppins-medium text-rose-700 ml-2 flex-1">
                  {formSubmitError ||
                    `Please review the ${Object.keys(formErrors).length} highlighted field${Object.keys(formErrors).length === 1 ? "" : "s"} above.`}
                </Text>
              </View>
            )}

            {confirmDiscardRegister ? (
              <View className="flex-row items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                <Text className="text-xs font-poppins-semibold text-amber-900 flex-1">
                  Discard unsaved changes?
                </Text>
                <View className="flex-row items-center gap-2">
                  <TouchableOpacity
                    onPress={() => setConfirmDiscardRegister(false)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-amber-200"
                  >
                    <Text className="text-xs font-poppins-semibold text-[#334155]">
                      Keep Editing
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={onClose}
                    className="px-3 py-1.5 rounded-lg bg-rose-600"
                  >
                    <Text className="text-xs font-poppins-bold text-white">
                      Discard
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View className="flex-row items-center justify-between gap-3">
                <TouchableOpacity
                  onPress={handleRequestClose}
                  disabled={isSubmittingBox}
                  className="px-5 py-2.5 bg-white border border-slate-200 rounded-xl items-center justify-center hover:bg-slate-50"
                >
                  <Text className="text-[#475569] text-xs font-poppins-bold">
                    Cancel
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleSubmit}
                  disabled={isSubmittingBox}
                  className={`px-6 py-2.5 rounded-xl items-center justify-center flex-row shadow-sm ${
                    isSubmittingBox
                      ? "bg-[#4d6029]/70"
                      : "bg-[#4d6029] hover:bg-[#3f4f21]"
                  }`}
                  activeOpacity={0.85}
                >
                  {isSubmittingBox ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Ionicons
                      name="checkmark-circle"
                      size={16}
                      color="#ffffff"
                    />
                  )}
                  <Text className="text-white text-xs font-poppins-bold ml-1.5">
                    {isSubmittingBox
                      ? editingBox
                        ? "Saving Changes..."
                        : "Registering Box..."
                      : editingBox
                        ? "Save Changes"
                        : "Save Box & Generate QR"}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
