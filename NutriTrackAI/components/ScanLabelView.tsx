import { localMealType } from '../lib/dateUtils';
import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Platform,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import { parseNutritionLabel } from "../lib/ocrParser";
import { ErrorModal } from "./ErrorModal";
import { StateView } from "./StateView";
import type { LabelData, OcrLineBox } from "../lib/types";

// Load native ML Kit OCR lazily so web bundles don't crash on import.
function getOcrModule(): typeof import("rn-mlkit-ocr").default | null {
  if (Platform.OS === "web") return null;
  try {
    const mod = require("rn-mlkit-ocr");
    return mod?.default ?? mod;
  } catch {
    return null;
  }
}

interface ScanLabelViewProps {
  onClose: () => void;
  onComplete: (
    data: LabelData,
    source: "ocr",
    uri?: string
  ) => void;
  onSearchFallback?: () => void;
}

export function ScanLabelView({ onClose, onComplete, onSearchFallback }: ScanLabelViewProps) {
  const insets = useSafeAreaInsets();
  if (Platform.OS === "web") {
    return (
      <View className="flex-1 bg-black">
        <View
          className="px-4 pb-3 flex-row items-center justify-between"
          style={{ paddingTop: Math.max(insets.top, 16) }}
        >
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close scanner"
            className="w-10 h-10 rounded-full bg-zinc-900 items-center justify-center"
          >
            <Feather name="x" size={20} color="white" />
          </Pressable>
          <Text className="text-base font-bold text-white">Packaged Food</Text>
          <View className="w-10" />
        </View>
        <View className="flex-1 items-center justify-center px-6">
          <StateView
            card
            icon="globe"
            tone="neutral"
            title="Scanner isn't available on web"
            description="Use the mobile app to scan nutrition labels, or search manually."
            primaryLabel="Search foods"
            onPrimary={onSearchFallback ?? onClose}
          />
        </View>
      </View>
    );
  }
  return <NativeScanLabelView onClose={onClose} onComplete={onComplete} />;
}

function NativeScanLabelView({ onClose, onComplete }: Omit<ScanLabelViewProps, "onSearchFallback">) {
  const [permission, requestPermission] = useCameraPermissions();
  const [flashOn, setFlashOn] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [hasRequested, setHasRequested] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const insets = useSafeAreaInsets();
  const busy = useRef(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain && !hasRequested) {
      setHasRequested(true);
      requestPermission();
    }
  }, [permission, hasRequested, requestPermission]);

  if (!permission) {
    return (
      <View className="flex-1 bg-black items-center justify-center">
        <ActivityIndicator size="large" color="#22c55e" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View className="flex-1 bg-black">
        <ErrorModal
          visible
          type="camera"
          openSettings={!permission.canAskAgain}
          onClose={onClose}
          onRetry={permission.canAskAgain ? requestPermission : undefined}
          onManualEntry={onClose}
        />
      </View>
    );
  }

  const handleScanLabel = async () => {
    if (!ready || busy.current || !cameraRef.current) return;
    const ocr = getOcrModule();
    if (!ocr) {
      Alert.alert(
        "Unavailable",
        "On-device label OCR is only supported on iOS and Android builds."
      );
      return;
    }

    busy.current = true;
    let stage = "capture";
    setIsProcessing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
        base64: false,
      });

      if (!photo?.uri) throw new Error("Failed to capture image");

      stage = "recognition";
      const recognized = await ocr.recognizeText(photo.uri);
      const blocks = recognized.blocks ?? [];
      const rawText = recognized.text?.trim() || blocks.map(b => b.text).join("\n");
      if (!rawText.trim()) stage = "empty";
      if (!rawText.trim()) throw new Error("No text detected. Move closer and try again.");
      const lineBoxes: OcrLineBox[] = [];
      for (const block of blocks) {
        if (Array.isArray(block?.lines) && block.lines.length > 0) {
          for (const line of block.lines) {
            lineBoxes.push({ text: line.text || "", frame: line.frame });
          }
        } else if (block?.text) {
          lineBoxes.push({ text: block.text, frame: block.frame });
        }
      }

      stage = "parser";
      const parsed = parseNutritionLabel(rawText, lineBoxes);
      const data: LabelData = {
        per100Calories: parsed.per100Calories,
        reviewLabel: parsed.reviewLabel,
        productName: "",
        mealType: localMealType(),
        servingSize: parsed.servingSize || "",
        calories: parsed.calories || "",
        protein: parsed.protein || "",
        carbs: parsed.carbs || "",
        fat: parsed.fat || "",
        sodium: parsed.sodium || "",
        sugar: parsed.sugar || "",
        rawOcrText: rawText,
      };

      onComplete(data, "ocr", photo.uri);
    } catch (err) {
      const hint = stage === "capture" ? "Could not take the photo. Hold still and retry."
        : stage === "empty" ? "No text detected. Move closer and avoid glare."
        : stage === "parser" ? "Text detected, but the nutrition table could not be parsed."
        : "Text recognition failed. Try a well-lit, upright photo.";
      console.warn("[OCR]", stage, (err as {code?: string})?.code);
      Alert.alert("Scan failed", hint + " (ocr_" + stage + ")");
    } finally {
      busy.current = false;
      setIsProcessing(false);
    }
  };

  return (
    <View className="flex-1 bg-black w-full relative overflow-hidden">
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFillObject}
        facing="back"
        enableTorch={flashOn}
        onCameraReady={() => setReady(true)}
        onMountError={() => Alert.alert("Camera unavailable", "Close and reopen the scanner. (camera_mount)")}
      />

      <View style={StyleSheet.absoluteFillObject} className="bg-black/30" />

      <View
        className="flex-1 z-10"
        style={{
          paddingTop: Math.max(insets.top, 16),
          paddingBottom: Math.max(insets.bottom, 24),
        }}
      >
        <View className="flex-row justify-between items-center p-4">
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close scanner"
            style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.9 : 1 }] }]}
            className="w-10 h-10 rounded-full bg-black/60 items-center justify-center"
          >
            <Feather name="x" size={24} color="white" />
          </Pressable>

          <Pressable
            onPress={() => setFlashOn(!flashOn)}
            accessibilityRole="button"
            accessibilityLabel={flashOn ? "Turn flash off" : "Turn flash on"}
            accessibilityState={{ selected: flashOn }}
            style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.9 : 1 }] }]}
            className="w-10 h-10 rounded-full bg-black/60 items-center justify-center"
          >
            <Feather
              name={flashOn ? "zap" : "zap-off"}
              size={24}
              color={flashOn ? "#fef08a" : "white"}
            />
          </Pressable>
        </View>

        <View className="items-center mt-2 px-6">
          <View className="bg-black/60 px-4 py-2 rounded-full">
            <Text className="text-white text-base font-medium text-center">
              Frame the nutrition table, then tap Scan Label
            </Text>
          </View>
        </View>

        <View className="flex-1 items-center justify-center relative px-8 py-4">
          <View className="w-full max-w-[280px] aspect-[3/4] rounded-3xl border border-green-500 bg-transparent flex items-center justify-center">
            <View className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-green-500 rounded-tl-3xl" />
            <View className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-green-500 rounded-tr-3xl" />
            <View className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-green-500 rounded-bl-3xl" />
            <View className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-green-500 rounded-br-3xl" />

            {isProcessing && (
              <View className="absolute bg-black/70 rounded-2xl p-4 flex-row items-center">
                <ActivityIndicator
                  size="small"
                  color="#22c55e"
                  style={{ marginRight: 8 }}
                />
                <Text className="text-white font-medium">Processing...</Text>
              </View>
            )}
          </View>

          <Text className="mt-6 text-white text-sm font-medium text-center max-w-[240px]">
            Line up the nutrition table &amp; tap Scan
          </Text>
        </View>

        <View className="p-8 pb-12 items-center justify-center mt-auto">
          <Pressable
            onPress={handleScanLabel}
            disabled={isProcessing || !ready}
            style={({ pressed }) => [
              { transform: [{ scale: pressed && !isProcessing ? 0.95 : 1 }] },
            ]}
            className={`w-full max-w-[240px] py-4 rounded-full items-center justify-center flex-row shadow-lg ${
              isProcessing ? "bg-zinc-800" : "bg-green-500 shadow-green-500/30"
            }`}
          >
            <Feather
              name="maximize"
              size={20}
              color={isProcessing ? "#71717a" : "black"}
              style={{ marginRight: 8 }}
            />
            <Text
              className={`text-lg font-bold ${
                isProcessing ? "text-zinc-400" : "text-black"
              }`}
            >
              Scan Label
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
