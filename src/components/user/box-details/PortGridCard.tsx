import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useMemo } from "react";
import { Text, TouchableOpacity, View } from "react-native";

import type { ClientConnectionItem } from "./types";

interface PortGridCardProps {
  totalPorts: number;
  portsOccupied: number;
  clients?: ClientConnectionItem[];
  onTapPort: (portNum: number, occupant: ClientConnectionItem | null) => void;
}

const PORT_COLUMNS = 6;

export function PortGridCard({
  totalPorts,
  portsOccupied,
  clients,
  onTapPort,
}: PortGridCardProps) {
  const portRows = useMemo(() => {
    const totalPortsCount = Math.max(1, Number(totalPorts) || 8);
    return Array.from(
      { length: Math.ceil(totalPortsCount / PORT_COLUMNS) },
      (_, rowIdx) =>
        Array.from({ length: PORT_COLUMNS }, (__, colIdx) => {
          const portNum = rowIdx * PORT_COLUMNS + colIdx + 1;
          return portNum <= totalPortsCount ? portNum : null;
        }),
    );
  }, [totalPorts]);

  const hasExplicitClients = Array.isArray(clients) && clients.length > 0;

  return (
    <View className="bg-white border border-slate-200/90 rounded-3xl p-4 mb-3.5 shadow-xs">
      <View className="flex-row items-center justify-between mb-2.5">
        <View className="flex-row items-center flex-1 mr-2">
          <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-2.5 shrink-0">
            <MaterialCommunityIcons name="lan" size={16} color="#4d6029" />
          </View>
          <View className="flex-1">
            <Text
              className="text-[13px] font-poppins-bold text-[#0f172a]"
              numberOfLines={1}
            >
              Port Allocation
            </Text>
            <Text
              className="text-[10px] font-poppins text-[#64748b]"
              numberOfLines={1}
            >
              Tap empty port to assign drop wire
            </Text>
          </View>
        </View>
        <View className="bg-[#4d6029]/10 border border-[#4d6029]/20 px-2.5 py-0.5 rounded-full shrink-0">
          <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
            {portsOccupied} / {totalPorts} Assigned
          </Text>
        </View>
      </View>

      {/* Interactive Port Legend */}
      <View className="flex-row items-center justify-between mb-3 px-0.5">
        <View className="flex-row items-center">
          <View className="w-2.5 h-2.5 rounded-full bg-[#4d6029] mr-1.5 shrink-0" />
          <Text className="text-[10px] font-poppins-medium text-[#475569]">
            Occupied
          </Text>
        </View>
        <View className="flex-row items-center">
          <View className="w-2.5 h-2.5 rounded-full bg-white border border-slate-300 mr-1.5 shrink-0" />
          <Text className="text-[10px] font-poppins-medium text-[#475569]">
            Available
          </Text>
        </View>
      </View>

      <View className="bg-slate-50/80 p-3 rounded-2xl border border-slate-200/80 gap-2">
        {portRows.map((rowPorts, rIdx) => (
          <View key={`port-row-${rIdx}`} className="flex-row gap-2">
            {rowPorts.map((portNum, cIdx) => {
              if (portNum === null) {
                return (
                  <View
                    key={`empty-slot-${rIdx}-${cIdx}`}
                    className="flex-1 h-12"
                  />
                );
              }

              const clientOnPort = (clients || []).find(
                (c) =>
                  c.portNumber === portNum ||
                  c.port === `Port ${portNum}` ||
                  c.port === `Port 0${portNum}` ||
                  parseInt(String(c.port || "").replace(/\D/g, ""), 10) ===
                    portNum,
              );
              const isOccupied = hasExplicitClients
                ? Boolean(clientOnPort)
                : portNum <= portsOccupied;
              const isSuspended = clientOnPort?.status === "DISCONNECTED";

              return (
                <TouchableOpacity
                  key={portNum}
                  onPress={() =>
                    onTapPort(
                      portNum,
                      isOccupied
                        ? clientOnPort || {
                            port: `Port ${portNum}`,
                            portNumber: portNum,
                            accountNumber: `26080000${String(portNum).padStart(
                              2,
                              "0",
                            )}`,
                            name: `Assigned Subscriber (P${portNum})`,
                            clientType: "Residential",
                            plan: "100 Mbps Fiber Plan",
                            status: "CONNECTED",
                          }
                        : null,
                    )
                  }
                  activeOpacity={0.75}
                  className={`flex-1 h-12 rounded-2xl items-center justify-center border ${
                    isOccupied
                      ? isSuspended
                        ? "bg-amber-600 border-amber-700 shadow-xs"
                        : "bg-[#4d6029] border-[#3e4e20] shadow-xs"
                      : "bg-white border-slate-200 shadow-xs"
                  }`}
                >
                  <Ionicons
                    name={isOccupied ? "hardware-chip" : "add-circle-outline"}
                    size={14}
                    color={isOccupied ? "#ffffff" : "#64748b"}
                  />
                  <Text
                    className={`text-[9px] font-poppins-bold mt-0.5 ${
                      isOccupied ? "text-white" : "text-[#64748b]"
                    }`}
                  >
                    P{portNum}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}
