import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState, useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authService, getPlatformAccessError } from "@/services/auth";
import { authState } from "@/services/auth-state";
import {
  API_BASE_URL,
  getActiveApiBaseUrl,
  loadCustomApiUrl,
  normalizeApiUrl,
  setCustomApiUrl,
} from "@/services/api-config";

export default function SignInScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Server URL settings state
  const [showServerModal, setShowServerModal] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState("");
  const [testStatus, setTestStatus] = useState<"idle" | "testing" | "success" | "error">("idle");
  const [testMessage, setTestMessage] = useState("");

  // Custom feedback / login failed modal state
  const [feedbackModal, setFeedbackModal] = useState<{
    visible: boolean;
    title: string;
    message: string;
    variant: "error" | "restricted" | "info";
    hint?: string;
  }>({
    visible: false,
    title: "",
    message: "",
    variant: "error",
  });

  // Hidden developer easter egg: tap logo 5 times in dev builds to reveal server settings
  const logoTapCountRef = useRef(0);
  const lastLogoTapTimeRef = useRef(0);

  const handleLogoPress = () => {
    if (!__DEV__) return;
    const now = Date.now();
    if (now - lastLogoTapTimeRef.current > 1500) {
      logoTapCountRef.current = 1;
    } else {
      logoTapCountRef.current += 1;
    }
    lastLogoTapTimeRef.current = now;

    if (logoTapCountRef.current >= 5) {
      logoTapCountRef.current = 0;
      setServerUrlInput(getActiveApiBaseUrl());
      setTestStatus("idle");
      setTestMessage("");
      setShowServerModal(true);
    }
  };

  useEffect(() => {
    loadCustomApiUrl().then((custom) => {
      setServerUrlInput(custom || API_BASE_URL);
    });
  }, []);

  const handleTestConnection = async () => {
    const urlToTest = normalizeApiUrl(serverUrlInput.trim() || API_BASE_URL);
    setServerUrlInput(urlToTest);
    setTestStatus("testing");
    setTestMessage("Testing connection...");
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`${urlToTest}/auth/check-availability`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Bypass-Tunnel-Reminder": "true" },
        body: JSON.stringify({ email: "healthcheck@test.com" }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok || res.status === 200 || res.status === 400) {
        setTestStatus("success");
        setTestMessage("Connected to server successfully!");
      } else {
        let detailMsg = `Server returned HTTP ${res.status}`;
        try {
          const errData = await res.json();
          if (errData.detail) detailMsg = `Server: ${errData.detail}`;
          else if (errData.error) detailMsg = `Server: ${errData.error}`;
        } catch {}
        setTestStatus("error");
        setTestMessage(detailMsg);
      }
    } catch (err: any) {
      setTestStatus("error");
      setTestMessage(err.message || "Failed to connect to host.");
    }
  };

  const handleSaveServerUrl = async () => {
    const clean = normalizeApiUrl(serverUrlInput.trim() || API_BASE_URL);
    setServerUrlInput(clean);
    await setCustomApiUrl(clean === API_BASE_URL ? null : clean);
    setShowServerModal(false);
    showCustomModal("Server Updated", `Active backend URL:\n${clean}`, "info");
  };

  const handleResetServerUrl = async () => {
    await setCustomApiUrl(null);
    setServerUrlInput(API_BASE_URL);
    setTestStatus("idle");
    setTestMessage("");
    showCustomModal("Server Reset", `Reset to default:\n${API_BASE_URL}`, "info");
  };

  const { width } = useWindowDimensions();
  const isWeb = Platform.OS === "web";
  const isDesktopWeb = isWeb && width >= 768;
  const appVersion = Constants.expoConfig?.version || "1.0.0";

  const showCustomModal = (
    title: string,
    message: string,
    variant: "error" | "restricted" | "info" = "error",
    hint?: string
  ) => {
    if (variant !== "info") {
      setErrorMsg(message);
    }
    setFeedbackModal({
      visible: true,
      title,
      message,
      variant,
      hint,
    });
  };

  const handleSignIn = async () => {
    setErrorMsg(null);
    const cleanEmail = email.trim().toLowerCase();

    // 1. Email required
    if (!cleanEmail) {
      showCustomModal("Missing Email", "Please enter your email address to continue.");
      return;
    }

    // 2. Email format check (allows standard email format or 'admin' shorthand)
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (cleanEmail !== "admin" && !emailRegex.test(cleanEmail)) {
      showCustomModal("Invalid Email", "Please enter a valid email address (e.g. user@domain.com).");
      return;
    }

    // 3. Password required
    if (!password) {
      showCustomModal("Missing Password", "Please enter your account password.");
      return;
    }

    // 4. Password minimum length
    if (password.length < 6) {
      showCustomModal("Invalid Password", "Password must be at least 6 characters long.");
      return;
    }

    try {
      setIsLoading(true);
      const res = await authService.login(cleanEmail, password);

      if (!res.success) {
        const msg = res.message || res.error || "Invalid email or password.";
        const isRestricted =
          res.code === "ADMIN_MOBILE_RESTRICTED" ||
          res.code === "USER_WEB_RESTRICTED" ||
          msg.toLowerCase().includes("cannot sign in through");

        if (isRestricted) {
          showCustomModal(
            "Login Failed",
            msg,
            "restricted",
            isWeb
              ? "Technician accounts are only accessible via the ScanOps Mobile App."
              : "Administrator accounts are only accessible via the Web Management Console."
          );
        } else {
          showCustomModal("Login Failed", msg, "error");
        }
        return;
      }

      const userRole = res.user?.role?.toLowerCase();
      const platformError = getPlatformAccessError(userRole);
      if (platformError) {
        authState.logout();
        showCustomModal(
          "Login Failed",
          platformError,
          "restricted",
          isWeb
            ? "Technician accounts are only accessible via the ScanOps Mobile App."
            : "Administrator accounts are only accessible via the Web Management Console."
        );
        return;
      }

      if (userRole === "admin") {
        router.replace("/admin/dashboard");
      } else {
        router.replace("/user/tabs/dashboard");
      }
    } catch (err: any) {
      showCustomModal("Login Failed", err.message || "An unexpected error occurred.", "error");
    } finally {
      setIsLoading(false);
    }
  };

  const renderFormFields = () => (
    <View className="w-full">
      {/* Error Banner */}
      {errorMsg && (
        <View className="mb-4 bg-rose-50 border border-rose-200 rounded-2xl p-3 flex-row items-center">
          <Ionicons name="alert-circle" size={18} color="#e11d48" />
          <Text className="text-xs font-poppins-medium text-rose-700 ml-2 flex-1">
            {errorMsg}
          </Text>
        </View>
      )}

      {/* Email Field */}
      <View className="mb-4">
        <Text className="text-[#1e293b] text-sm font-poppins-semibold mb-2">
          Email:
        </Text>
        <View
          className={`flex-row items-center rounded-2xl px-4 py-2.5 border shadow-sm ${
            isWeb
              ? "bg-[#f8fafc] border-slate-200 shadow-none"
              : "bg-white border-slate-100 shadow-slate-200/50"
          }`}
        >
          <Ionicons name="mail-outline" size={20} color="#94a3b8" />
          <TextInput
            placeholder="Enter your email"
            placeholderTextColor="#94a3b8"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            returnKeyType="next"
            className="flex-1 text-[#0f172a] ml-3 text-sm font-poppins"
          />
        </View>
      </View>

      {/* Password Field */}
      <View className={isWeb ? "mb-6" : "mb-2"}>
        <Text className="text-[#1e293b] text-sm font-poppins-semibold mb-2">
          Password:
        </Text>
        <View
          className={`flex-row items-center rounded-2xl px-4 py-2.5 border shadow-sm ${
            isWeb
              ? "bg-[#f8fafc] border-slate-200 shadow-none"
              : "bg-white border-slate-100 shadow-slate-200/50"
          }`}
        >
          <Ionicons
            name="lock-closed-outline"
            size={20}
            color="#94a3b8"
          />
          <TextInput
            placeholder="Enter your password"
            placeholderTextColor="#94a3b8"
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            returnKeyType="done"
            onSubmitEditing={handleSignIn}
            className="flex-1 text-[#0f172a] ml-3 text-sm font-poppins"
          />
          <TouchableOpacity
            onPress={() => setShowPassword(!showPassword)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons
              name={showPassword ? "eye-off-outline" : "eye-outline"}
              size={20}
              color="#94a3b8"
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Forgot Password Link: Mobile Only */}
      {!isWeb && (
        <View className="items-end mb-6">
          <TouchableOpacity
            onPress={() => router.push("/auth/forgot-password")}
            activeOpacity={0.7}
          >
            <Text className="text-[#4d6029] text-sm font-poppins-semibold">
              Forgot Password?
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Sign In Button */}
      <TouchableOpacity
        onPress={handleSignIn}
        disabled={isLoading}
        className={`bg-[#4d6029] active:opacity-90 py-4 rounded-2xl items-center justify-center shadow-md mb-4 ${
          isLoading ? "opacity-75" : ""
        }`}
        activeOpacity={0.85}
      >
        {isLoading ? (
          <View className="flex-row items-center">
            <ActivityIndicator size="small" color="#ffffff" />
            <Text className="text-white font-poppins-bold text-base ml-2">
              Signing In...
            </Text>
          </View>
        ) : (
          <Text className="text-white font-poppins-bold text-base">
            Sign In
          </Text>
        )}
      </TouchableOpacity>

      {/* Sign Up Link: Mobile Only */}
      {!isWeb && (
        <View className="flex-row items-center justify-center mt-2 mb-2">
          <Text className="text-[#64748b] text-sm font-poppins">
            Don&apos;t have an account?{" "}
          </Text>
          <TouchableOpacity
            onPress={() => router.push("/auth/sign-up")}
            activeOpacity={0.7}
          >
            <Text className="text-[#4d6029] font-poppins-bold text-sm">
              Sign Up
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-[#f0f3f6]">
      <StatusBar style="dark" />

      {isDesktopWeb ? (
        /* Desktop Web Split-Screen Layout: Green Brand Panel (Left) + Login Card (Right) */
        <View className="flex-1 flex-row">
          {/* Left Branding Panel */}
          <View
            className="w-[46%] lg:w-1/2 relative overflow-hidden justify-between p-10 lg:p-14"
            style={{
              backgroundColor: "#4d6029",
              ...({
                backgroundImage:
                  "linear-gradient(145deg, #5a7030 0%, #4d6029 48%, #34431a 100%)",
              } as any),
            }}
          >
            {/* Subtle Decorative Background Circles */}
            <View
              pointerEvents="none"
              className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-white/[0.06] border border-white/10"
            />
            <View
              pointerEvents="none"
              className="absolute -bottom-32 -right-24 w-96 h-96 rounded-full bg-white/[0.05] border border-white/10"
            />
            <View
              pointerEvents="none"
              className="absolute top-1/2 -right-16 w-48 h-48 rounded-full bg-[#c5e080]/[0.06]"
            />

            {/* Top Portal Pill */}
            <View className="flex-row items-center self-start bg-white/10 border border-white/15 rounded-full px-4 py-1.5 z-10">
              <View className="w-2 h-2 rounded-full bg-[#c5e080] mr-2" />
              <Text className="text-white/90 text-xs font-poppins-semibold tracking-wide">
                Web Management Console
              </Text>
            </View>

            {/* Centerpiece: ScanOps Logo & Identity */}
            <View className="items-center justify-center my-auto py-8 z-10">
              <TouchableOpacity
                onPress={handleLogoPress}
                activeOpacity={0.85}
                className="w-32 h-32 rounded-[32px] bg-white items-center justify-center mb-7 shadow-xl"
              >
                <Image
                  source={require("@/assets/images/splash-icon.png")}
                  style={{ width: 92, height: 92 }}
                  resizeMode="contain"
                />
              </TouchableOpacity>

              <Text className="text-4xl lg:text-5xl font-poppins-extrabold text-white tracking-tight text-center">
                ScanOps
              </Text>

              <View className="w-12 h-1 rounded-full bg-[#c5e080]/80 my-4" />

              <Text className="text-white/80 text-sm lg:text-base font-poppins-medium text-center max-w-xs leading-6">
                QR-Based Distribution Box &amp; Field Operations Portal
              </Text>
            </View>

            {/* Bottom Brand Footer */}
            <View className="items-center z-10">
              <Text className="text-white/55 text-xs font-poppins text-center">
                ScanOps · Version {appVersion}
              </Text>
            </View>
          </View>

          {/* Right Login Card Panel */}
          <View className="flex-1 bg-[#f0f3f6]">
            <ScrollView
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: "center",
                paddingHorizontal: 32,
                paddingVertical: 32,
              }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View className="w-full max-w-md bg-white rounded-3xl p-8 lg:p-10 shadow-xl shadow-slate-300/40 border border-slate-200/70 self-center my-auto">
                {/* Card Header */}
                <View className="items-center mb-8">
                  <View className="flex-row items-center bg-[#4d6029]/10 border border-[#4d6029]/15 rounded-full px-3.5 py-1 mb-4">
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={14}
                      color="#4d6029"
                    />
                    <Text className="text-[#4d6029] text-xs font-poppins-semibold ml-1.5">
                      Administrator Sign In
                    </Text>
                  </View>
                  <Text className="text-3xl font-poppins-bold text-[#0f172a] tracking-tight text-center">
                    Welcome Back!
                  </Text>
                  <Text className="text-[#64748b] text-sm mt-1.5 font-poppins-medium text-center">
                    Sign in to continue
                  </Text>
                </View>

                {renderFormFields()}

                {/* Subtle Card Footer */}
                <View className="border-t border-slate-100 pt-4 mt-1 flex-row items-center justify-center">
                  <Ionicons name="lock-closed" size={13} color="#94a3b8" />
                  <Text className="text-[#94a3b8] text-xs font-poppins ml-1.5">
                    Authorized administrators only
                  </Text>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      ) : (
        /* Mobile & Mobile-Responsive Layout (Untouched) */
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1"
        >
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "center",
              paddingHorizontal: isWeb ? 16 : 24,
              paddingVertical: 24,
            }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Card wrapper for Web, simple wrapper for Mobile */}
            <View
              className={
                isWeb
                  ? "w-full max-w-md bg-white rounded-3xl p-8 sm:p-10 shadow-xl shadow-slate-300/40 border border-slate-200/70 self-center my-auto"
                  : "w-full max-w-sm self-center"
              }
            >
              {/* Top Brand QR Icon (Tap 5 times to reveal hidden Server Settings) */}
              <View className="items-center mb-8">
                <TouchableOpacity
                  onPress={handleLogoPress}
                  activeOpacity={0.85}
                  className="w-16 h-16 rounded-2xl bg-[#4d6029] items-center justify-center shadow-sm mb-4"
                >
                  <Image
                    source={require("@/assets/images/app-logo-white.png")}
                    style={{ width: 36, height: 36 }}
                    resizeMode="contain"
                  />
                </TouchableOpacity>
                <Text className="text-3xl font-poppins-bold text-[#0f172a] tracking-tight text-center">
                  Welcome Back!
                </Text>
                <Text className="text-[#64748b] text-sm mt-1.5 font-poppins-medium text-center">
                  Sign in to continue
                </Text>
              </View>

              {/* Form Fields */}
              {renderFormFields()}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      {/* Backend Server Settings Modal */}
      <Modal
        visible={showServerModal}
        transparent
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => setShowServerModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 bg-black/60 justify-center items-center px-5"
        >
          <View className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-slate-100">
            <View className="flex-row items-center justify-between mb-3">
              <View className="flex-row items-center">
                <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-2.5">
                  <Ionicons name="server" size={18} color="#4d6029" />
                </View>
                <Text className="text-base font-poppins-bold text-[#0f172a]">
                  Server Settings
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowServerModal(false)}
                className="p-1 rounded-full bg-slate-100"
              >
                <Ionicons name="close" size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text className="text-xs text-[#64748b] font-poppins mb-3.5 leading-relaxed">
              Configure backend API URL without rebuilding the app. Ideal for Vercel production, remote servers, or local Wi-Fi.
            </Text>

            <Text className="text-[#1e293b] text-xs font-poppins-semibold mb-1.5">
              Backend API Base URL:
            </Text>
            <TextInput
              placeholder="https://qr-scan-tech.vercel.app/api"
              placeholderTextColor="#94a3b8"
              value={serverUrlInput}
              onChangeText={(text) => {
                setServerUrlInput(text);
                setTestStatus("idle");
                setTestMessage("");
              }}
              autoCapitalize="none"
              autoCorrect={false}
              className="w-full bg-[#f8fafc] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-[#0f172a] font-poppins mb-3"
            />

            {testStatus !== "idle" && (
              <View
                className={`p-2.5 rounded-xl mb-3 flex-row items-center ${
                  testStatus === "testing"
                    ? "bg-slate-100 border border-slate-200"
                    : testStatus === "success"
                    ? "bg-emerald-50 border border-emerald-200"
                    : "bg-rose-50 border border-rose-200"
                }`}
              >
                {testStatus === "testing" && (
                  <ActivityIndicator size="small" color="#4d6029" className="mr-2" />
                )}
                {testStatus === "success" && (
                  <Ionicons name="checkmark-circle" size={16} color="#059669" className="mr-2" />
                )}
                {testStatus === "error" && (
                  <Ionicons name="alert-circle" size={16} color="#e11d48" className="mr-2" />
                )}
                <Text
                  className={`text-xs font-poppins-medium flex-1 ${
                    testStatus === "testing"
                      ? "text-slate-600"
                      : testStatus === "success"
                      ? "text-emerald-700"
                      : "text-rose-700"
                  }`}
                >
                  {testMessage}
                </Text>
              </View>
            )}

            <View className="flex-row gap-2 mb-3">
              <TouchableOpacity
                onPress={handleTestConnection}
                disabled={testStatus === "testing"}
                className="flex-1 bg-slate-100 border border-slate-200 py-2.5 rounded-xl items-center"
              >
                <Text className="text-slate-700 font-poppins-semibold text-xs">
                  Test Connection
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleResetServerUrl}
                className="bg-slate-100 border border-slate-200 px-3.5 py-2.5 rounded-xl items-center"
              >
                <Text className="text-slate-600 font-poppins text-xs">Reset</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={handleSaveServerUrl}
              className="w-full bg-[#4d6029] py-3 rounded-xl items-center shadow-sm"
              activeOpacity={0.85}
            >
              <Text className="text-white font-poppins-bold text-sm">
                Save & Apply
              </Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Custom Login Failed / Feedback Modal */}
      <Modal
        visible={feedbackModal.visible}
        transparent
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => setFeedbackModal((prev) => ({ ...prev, visible: false }))}
      >
        <View
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(15, 23, 42, 0.65)" }}
        >
          <View className="w-full max-w-sm bg-white rounded-3xl p-6 items-center shadow-2xl border border-slate-100">
            {/* Top Close Button */}
            <View className="w-full items-end -mb-2">
              <TouchableOpacity
                onPress={() => setFeedbackModal((prev) => ({ ...prev, visible: false }))}
                className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center active:opacity-70"
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={18} color="#64748b" />
              </TouchableOpacity>
            </View>

            {/* Status Icon Badge */}
            <View
              className={`w-16 h-16 rounded-3xl items-center justify-center mb-4 border ${
                feedbackModal.variant === "info"
                  ? "bg-[#4d6029]/10 border-[#4d6029]/20"
                  : feedbackModal.variant === "restricted"
                  ? "bg-amber-50 border-amber-200"
                  : "bg-rose-50 border-rose-200"
              }`}
            >
              <MaterialCommunityIcons
                name={
                  feedbackModal.variant === "info"
                    ? "check-circle-outline"
                    : feedbackModal.variant === "restricted"
                    ? "shield-lock-outline"
                    : "alert-circle-outline"
                }
                size={34}
                color={
                  feedbackModal.variant === "info"
                    ? "#4d6029"
                    : feedbackModal.variant === "restricted"
                    ? "#d97706"
                    : "#e11d48"
                }
              />
            </View>

            {/* Modal Title */}
            <Text className="text-xl font-poppins-bold text-[#0f172a] text-center mb-1.5">
              {feedbackModal.title}
            </Text>

            {/* Message */}
            <Text className="text-xs font-poppins text-[#64748b] text-center mb-4 leading-relaxed px-2">
              {feedbackModal.message}
            </Text>

            {/* Optional Hint Banner for Platform Restrictions */}
            {feedbackModal.hint ? (
              <View className="w-full bg-amber-50/80 border border-amber-200/90 rounded-2xl p-3 mb-5 flex-row items-center">
                <Ionicons
                  name={isWeb ? "phone-portrait-outline" : "desktop-outline"}
                  size={16}
                  color="#b45309"
                />
                <Text className="text-[11px] font-poppins-medium text-amber-900 ml-2 flex-1 leading-4">
                  {feedbackModal.hint}
                </Text>
              </View>
            ) : null}

            {/* Primary Action Button */}
            <TouchableOpacity
              onPress={() => setFeedbackModal((prev) => ({ ...prev, visible: false }))}
              className={`w-full py-3.5 rounded-2xl items-center justify-center flex-row shadow-sm active:opacity-90 ${
                feedbackModal.variant === "info"
                  ? "bg-[#4d6029] shadow-[#4d6029]/30"
                  : "bg-rose-600 shadow-rose-600/25"
              }`}
              activeOpacity={0.85}
            >
              <Text className="text-white text-sm font-poppins-bold">
                {feedbackModal.variant === "info" ? "Done" : "Try Again"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
