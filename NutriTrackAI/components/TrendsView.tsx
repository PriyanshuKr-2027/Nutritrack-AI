import React, { useMemo, useState } from "react";
import { View, Text, Pressable, ScrollView, Dimensions, ActivityIndicator } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import Svg, { Defs, LinearGradient, Stop, Path, Line, Text as SvgText, G, Circle } from "react-native-svg";
import Animated, { FadeIn } from "react-native-reanimated";
import { supabase, useSession } from "../lib/supabase";
import {
  getLocalDateString,
  getLocalDateKeyFromIso,
  getLocalDayRangeUtc,
  shiftLocalDate,
  parseLocalDate,
} from "../lib/dateUtils";
import { queryKeys } from "../lib/queryKeys";
import { TABULAR_NUMS, hapticSelection } from "../lib/motion";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

type MetricType = "calories" | "protein" | "carbs" | "fat" | "fiber";
type PeriodType = "7days" | "30days";

interface DailyPoint {
  dateKey: string;
  day: string;
  fullLabel: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  logged: boolean;
}

const METRIC_META: Record<
  MetricType,
  { label: string; unit: string; color: string; textClass: string; lineClass: string }
> = {
  calories: { label: "Calories", unit: "kcal", color: "#22c55e", textClass: "text-white", lineClass: "bg-white" },
  protein: { label: "Protein", unit: "g", color: "#22d3ee", textClass: "text-cyan-400", lineClass: "bg-cyan-400" },
  carbs: { label: "Carbs", unit: "g", color: "#facc15", textClass: "text-yellow-400", lineClass: "bg-yellow-400" },
  fat: { label: "Fat", unit: "g", color: "#3b82f6", textClass: "text-blue-500", lineClass: "bg-blue-500" },
  fiber: { label: "Fiber", unit: "g", color: "#34d399", textClass: "text-emerald-400", lineClass: "bg-emerald-400" },
};

interface TrendsViewProps {
  onLogMeal?: () => void;
}

export function TrendsView({ onLogMeal }: TrendsViewProps) {
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodType>("7days");
  const [selectedMetric, setSelectedMetric] = useState<MetricType>("calories");
  const [inspectedIndex, setInspectedIndex] = useState<number | null>(null);

  const numDays = selectedPeriod === "7days" ? 7 : 30;

  const { data: trendData, isLoading, error } = useQuery({
    queryKey: queryKeys.trends(user?.id, numDays),
    enabled: !!user?.id,
    queryFn: async () => {
      const todayStr = getLocalDateString();
      const startStr = shiftLocalDate(todayStr, -(numDays - 1));
      const { startIso } = getLocalDayRangeUtc(startStr);
      const { endIso } = getLocalDayRangeUtc(todayStr);
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

      const [{ data: profile }, summaryRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("calorie_goal, protein_goal_g, carbs_goal_g, fat_goal_g")
          .eq("id", user!.id)
          .maybeSingle(),
        supabase.rpc("get_daily_nutrition_summary", {
          p_start: startIso,
          p_end: endIso,
          p_tz: tz,
        }),
      ]);

      const byDay = new Map<
        string,
        { calories: number; protein: number; carbs: number; fat: number; fiber: number; logged: boolean }
      >();
      for (let i = 0; i < numDays; i++) {
        const key = shiftLocalDate(startStr, i);
        byDay.set(key, { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, logged: false });
      }

      if (!summaryRes.error && Array.isArray(summaryRes.data)) {
        for (const row of summaryRes.data as any[]) {
          const bucket = byDay.get(row.day_key);
          if (!bucket) continue;
          bucket.calories = Number(row.calories || 0);
          bucket.protein = Number(row.protein_g || 0);
          bucket.carbs = Number(row.carbs_g || 0);
          bucket.fat = Number(row.fat_g || 0);
          bucket.fiber = Number(row.fiber_g || 0);
          bucket.logged = Number(row.meal_count || 0) > 0;
        }
      } else {
        if (summaryRes.error && summaryRes.error.code !== "PGRST202") {
          throw summaryRes.error;
        }
        const { data: meals, error: mealsErr } = await supabase
          .from("meals")
          .select(`
            id, logged_at, total_calories, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g,
            meal_items(calories, protein_g, carbs_g, fat_g, fiber_g)
          `)
          .eq("user_id", user!.id)
          .gte("logged_at", startIso)
          .lte("logged_at", endIso)
          .order("logged_at", { ascending: true });

        if (mealsErr) throw mealsErr;

        for (const m of meals || []) {
          const key = getLocalDateKeyFromIso(m.logged_at);
          const bucket = byDay.get(key);
          if (!bucket) continue;

          const items = Array.isArray((m as any).meal_items) ? (m as any).meal_items : [];
          const sumCal = items.reduce((s: number, i: any) => s + Number(i.calories || 0), 0);
          const sumPro = items.reduce((s: number, i: any) => s + Number(i.protein_g || 0), 0);
          const sumCarb = items.reduce((s: number, i: any) => s + Number(i.carbs_g || 0), 0);
          const sumFat = items.reduce((s: number, i: any) => s + Number(i.fat_g || 0), 0);
          const sumFib = items.reduce((s: number, i: any) => s + Number(i.fiber_g || 0), 0);

          bucket.calories += Number(m.total_calories || 0) || sumCal;
          bucket.protein += Number(m.total_protein_g || 0) || sumPro;
          bucket.carbs += Number(m.total_carbs_g || 0) || sumCarb;
          bucket.fat += Number(m.total_fat_g || 0) || sumFat;
          bucket.fiber += Number((m as any).total_fiber_g || 0) || sumFib;
          bucket.logged = true;
        }
      }

      const points: DailyPoint[] = Array.from(byDay.entries()).map(([dateKey, vals]) => {
        const d = parseLocalDate(dateKey);
        return {
          dateKey,
          day:
            numDays === 7
              ? d.toLocaleDateString("en-US", { weekday: "short" })
              : String(d.getDate()),
          fullLabel: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
          calories: Math.round(vals.calories),
          protein: Math.round(vals.protein),
          carbs: Math.round(vals.carbs),
          fat: Math.round(vals.fat),
          fiber: Math.round(vals.fiber),
          logged: vals.logged,
        };
      });

      return {
        points,
        goals: {
          calories: profile?.calorie_goal || 2000,
          protein: profile?.protein_goal_g || 150,
          carbs: profile?.carbs_goal_g || 200,
          fat: profile?.fat_goal_g || 65,
          fiber: 30,
        },
      };
    },
  });

  const meta = METRIC_META[selectedMetric];
  const points = trendData?.points || [];
  const loggedPoints = useMemo(() => points.filter((p) => p.logged), [points]);
  const hasData = loggedPoints.length > 0;
  const goalValue = Math.max(1, trendData?.goals[selectedMetric] || 2000);

  const values = points.map((p) => p[selectedMetric]);
  const loggedValues = loggedPoints.map((p) => p[selectedMetric]);

  const highest = hasData ? Math.max(...loggedValues) : 0;
  const lowest = hasData ? Math.min(...loggedValues) : 0;
  const average = hasData
    ? Math.round(loggedValues.reduce((sum, v) => sum + v, 0) / loggedValues.length)
    : 0;
  const avgFiber = hasData
    ? Math.round(loggedPoints.reduce((sum, p) => sum + p.fiber, 0) / loggedPoints.length)
    : 0;

  const goalsAchieved = loggedValues.filter((v) =>
    selectedMetric === "protein" || selectedMetric === "fiber"
      ? v >= goalValue * 0.9
      : v <= goalValue * 1.05
  ).length;

  const deltaPct = useMemo(() => {
    if (loggedValues.length < 2) return null;
    const mid = Math.floor(loggedValues.length / 2);
    const first = loggedValues.slice(0, mid);
    const second = loggedValues.slice(mid);
    const firstAvg = first.reduce((s, v) => s + v, 0) / first.length;
    const secondAvg = second.reduce((s, v) => s + v, 0) / second.length;
    if (firstAvg <= 0) return null;
    return Math.round(((secondAvg - firstAvg) / firstAvg) * 1000) / 10;
  }, [loggedValues]);

  const chartWidth = Math.max(240, SCREEN_WIDTH - 48);
  const chartHeight = 250;
  const padding = { top: 32, right: 42, bottom: 36, left: 42 };
  const innerWidth = chartWidth - padding.left - padding.right;
  const innerHeight = chartHeight - padding.top - padding.bottom;

  const rawMax = Math.max(...values, goalValue, 1) * 1.15;
  const maxValue = selectedMetric === "calories"
    ? Math.max(500, Math.ceil(rawMax / 500) * 500)
    : Math.max(20, Math.ceil(rawMax / 20) * 20);

  const yTicks = [0.25, 0.5, 0.75, 1].map((frac) => Math.round(maxValue * frac));
  const xScale = (index: number) =>
    points.length <= 1 ? innerWidth / 2 : (index / (points.length - 1)) * innerWidth;
  const yScale = (value: number) => innerHeight - (Math.min(value, maxValue) / maxValue) * innerHeight;

  const formatTick = (val: number) =>
    selectedMetric === "calories" && val >= 1000
      ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k`
      : String(val);

  const generateSmoothPath = () => {
    if (points.length === 0) return "";
    const pts = points.map((d, i) => ({ x: xScale(i), y: yScale(d[selectedMetric]) }));
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;

    let path = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const current = pts[i];
      const next = pts[i + 1];
      const controlX = (current.x + next.x) / 2;
      path += ` C ${controlX} ${current.y}, ${controlX} ${next.y}, ${next.x} ${next.y}`;
    }
    return path;
  };

  const generateFillPath = () => {
    if (points.length < 2) return "";
    return `${generateSmoothPath()} L ${innerWidth} ${innerHeight} L 0 ${innerHeight} Z`;
  };

  const handleScrubAt = (locationX: number) => {
    if (points.length === 0) return;
    const relX = Math.max(0, Math.min(innerWidth, locationX - padding.left));
    const idx =
      points.length <= 1 ? 0 : Math.round((relX / innerWidth) * (points.length - 1));
    if (idx !== inspectedIndex) {
      hapticSelection();
      setInspectedIndex(idx);
    }
  };

  const inspectedPoint =
    inspectedIndex !== null && inspectedIndex >= 0 && inspectedIndex < points.length
      ? points[inspectedIndex]
      : null;

  const goalLineY = yScale(goalValue);

  return (
    <View className="flex-1 bg-black w-full">
      <View
        className="px-6 pb-6 items-center"
        style={{ paddingTop: Math.max(insets.top, 16) + 8 }}
      >
        <Text className="text-xl font-semibold text-white tracking-tight">Trends</Text>
      </View>

      <ScrollView
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Period Selector */}
        <View className="flex-row bg-zinc-900 rounded-2xl p-1 mb-8 border border-zinc-800/50">
          {(["7days", "30days"] as PeriodType[]).map((period) => (
            <Pressable
              key={period}
              onPress={() => {
                if (selectedPeriod !== period) {
                  hapticSelection();
                  setInspectedIndex(null);
                }
                setSelectedPeriod(period);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: selectedPeriod === period }}
              className={`flex-1 py-3 items-center rounded-xl ${
                selectedPeriod === period ? "bg-zinc-800" : ""
              }`}
            >
              <Text
                className={`font-medium ${
                  selectedPeriod === period ? "text-white" : "text-zinc-500"
                }`}
              >
                {period === "7days" ? "7 Days" : "30 Days"}
              </Text>
            </Pressable>
          ))}
        </View>

        {isLoading ? (
          <View className="py-20 items-center">
            <ActivityIndicator size="large" color="#22c55e" />
          </View>
        ) : error ? (
          <View className="bg-red-500/10 border border-red-500/30 rounded-2xl p-6 items-center mt-8">
            <Text className="text-red-400 text-sm text-center">
              Could not load your trends right now.
            </Text>
          </View>
        ) : !hasData ? (
          <View className="flex-col items-center justify-center mt-12 py-12">
            <View className="w-24 h-24 rounded-full bg-zinc-900 items-center justify-center mb-6 border-2 border-zinc-800">
              <Feather name="trending-up" size={40} color="#52525b" />
            </View>
            <Text className="text-2xl font-bold text-white mb-3 text-center">
              Keep logging to see trends
            </Text>
            <Text className="text-zinc-500 text-center mb-8 px-4 leading-relaxed">
              No meals logged in the past {numDays} days yet. Log a meal to start tracking your progress.
            </Text>
            <Pressable
              onPress={onLogMeal}
              className="bg-green-500 rounded-full px-8 py-4 flex-row items-center justify-center gap-2"
            >
              <Feather name="plus" size={20} color="black" />
              <Text className="text-black font-bold">Log Your First Meal</Text>
            </Pressable>
          </View>
        ) : (
          <Animated.View entering={FadeIn.duration(400)} className="w-full">
            {/* Hero Metric / Inspected Day Tooltip */}
            <View className="mb-6 flex-row items-start justify-between">
              <View>
                <Text className="text-xs text-zinc-500 font-medium uppercase tracking-wider mb-2">
                  {inspectedPoint
                    ? `${inspectedPoint.fullLabel}${inspectedPoint.logged ? "" : " (No logs)"}`
                    : `Daily Average (${loggedPoints.length} logged day${loggedPoints.length !== 1 ? "s" : ""})`}
                </Text>
                <View className="flex-row items-end gap-2">
                  <Text
                    style={[TABULAR_NUMS, { letterSpacing: -1, lineHeight: 52 }]}
                    className="text-5xl font-bold text-white"
                  >
                    {(inspectedPoint ? inspectedPoint[selectedMetric] : average).toLocaleString()}
                  </Text>
                  <Text className="text-zinc-500 text-base font-medium mb-1.5">
                    {meta.unit}
                  </Text>
                </View>
              </View>
              {inspectedPoint ? (
                <Pressable
                  onPress={() => setInspectedIndex(null)}
                  className="bg-zinc-800 border border-zinc-700 px-3 py-1.5 rounded-full flex-row items-center gap-1"
                >
                  <Text className="text-xs text-zinc-300 font-medium">Reset</Text>
                  <Feather name="x" size={12} color="#d4d4d8" />
                </Pressable>
              ) : (
                deltaPct !== null && (
                  <View className="flex-row items-center gap-1.5 bg-zinc-800/80 px-3 py-1.5 rounded-full border border-zinc-700">
                    <Feather
                      name={deltaPct >= 0 ? "arrow-up-right" : "arrow-down-right"}
                      size={14}
                      color="#a1a1aa"
                    />
                    <Text className="text-xs text-zinc-400 font-medium">
                      {deltaPct >= 0 ? "+" : ""}
                      {deltaPct}%
                    </Text>
                  </View>
                )
              )}
            </View>

            {/* Metric Selector (includes Fiber) */}
            <View className="flex-row items-center justify-between mb-6 pb-1 pl-1 mt-4 border-b border-zinc-900">
              {(["calories", "protein", "carbs", "fat", "fiber"] as MetricType[]).map((metric) => {
                const isActive = selectedMetric === metric;
                const m = METRIC_META[metric];
                return (
                  <Pressable
                    key={metric}
                    onPress={() => {
                      if (selectedMetric !== metric) {
                        hapticSelection();
                        setInspectedIndex(null);
                      }
                      setSelectedMetric(metric);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    className="pb-3 px-1 min-h-[40px] justify-end relative"
                  >
                    <Text className={`text-sm font-medium ${isActive ? m.textClass : "text-zinc-500"}`}>
                      {m.label}
                    </Text>
                    {isActive && (
                      <View className={`absolute bottom-0 left-0 right-0 h-0.5 ${m.lineClass}`} />
                    )}
                  </Pressable>
                );
              })}
            </View>

            {/* Interactive Chart */}
            <Text className="text-[11px] text-zinc-600 mb-2">
              Tap or drag along chart to inspect daily values
            </Text>
            <View
              className="mb-6 bg-black"
              style={{ height: chartHeight + 10 }}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderGrant={(e) => handleScrubAt(e.nativeEvent.locationX)}
              onResponderMove={(e) => handleScrubAt(e.nativeEvent.locationX)}
            >
              <Svg width={chartWidth} height={chartHeight}>
                <Defs>
                  <LinearGradient id={`grad-${selectedMetric}`} x1="0%" y1="0%" x2="0%" y2="100%">
                    <Stop offset="0%" stopColor={meta.color} stopOpacity={0.35} />
                    <Stop offset="100%" stopColor={meta.color} stopOpacity={0} />
                  </LinearGradient>
                </Defs>

                <G x={padding.left} y={padding.top}>
                  {yTicks.map((tick) => {
                    const y = yScale(tick);
                    return (
                      <SvgText
                        key={tick}
                        x={-8}
                        y={y}
                        fill="#52525b"
                        fontSize={10}
                        fontWeight="500"
                        textAnchor="end"
                        alignmentBaseline="middle"
                      >
                        {formatTick(tick)}
                      </SvgText>
                    );
                  })}

                  <Line
                    x1={0}
                    y1={goalLineY}
                    x2={innerWidth}
                    y2={goalLineY}
                    stroke="#3f3f46"
                    strokeWidth={1}
                    strokeDasharray="4 4"
                    opacity={0.7}
                  />
                  <SvgText
                    x={innerWidth + 6}
                    y={goalLineY}
                    fill="#71717a"
                    fontSize={9}
                    fontWeight="600"
                    alignmentBaseline="middle"
                  >
                    GOAL
                  </SvgText>

                  {points.length >= 2 && (
                    <Path d={generateFillPath()} fill={`url(#grad-${selectedMetric})`} />
                  )}

                  <Path
                    d={generateSmoothPath()}
                    fill="none"
                    stroke={meta.color}
                    strokeWidth={3}
                  />

                  {selectedPeriod === "7days" &&
                    points.map((d, i) => (
                      <Circle
                        key={d.dateKey}
                        cx={xScale(i)}
                        cy={yScale(d[selectedMetric])}
                        r={inspectedIndex === i ? 6 : d.logged ? 4 : 2}
                        fill={d.logged ? meta.color : "#3f3f46"}
                      />
                    ))}

                  {inspectedPoint && inspectedIndex !== null && (
                    <>
                      <Line
                        x1={xScale(inspectedIndex)}
                        y1={0}
                        x2={xScale(inspectedIndex)}
                        y2={innerHeight}
                        stroke={meta.color}
                        strokeWidth={1}
                        strokeDasharray="3 3"
                        opacity={0.8}
                      />
                      <Circle
                        cx={xScale(inspectedIndex)}
                        cy={yScale(inspectedPoint[selectedMetric])}
                        r={7}
                        fill="#09090b"
                        stroke={meta.color}
                        strokeWidth={2.5}
                      />
                    </>
                  )}

                  {points.map((d, i) => {
                    const show =
                      selectedPeriod === "7days" || i % 5 === 0 || i === points.length - 1;
                    if (!show) return null;
                    return (
                      <SvgText
                        key={d.dateKey}
                        x={xScale(i)}
                        y={innerHeight + 20}
                        fill={inspectedIndex === i ? "#ffffff" : "#71717a"}
                        fontSize={11}
                        fontWeight={inspectedIndex === i ? "700" : "500"}
                        textAnchor="middle"
                      >
                        {d.day}
                      </SvgText>
                    );
                  })}
                </G>
              </Svg>
            </View>

            {/* Summary Stats */}
            <View className="flex-row justify-between mb-6 w-full border-t border-zinc-900 pt-6">
              <View className="flex-1 items-start">
                <Text className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold mb-1">
                  Highest
                </Text>
                <Text style={TABULAR_NUMS} className="text-xl font-bold text-white">
                  {highest.toLocaleString()} {meta.unit}
                </Text>
              </View>
              <View className="flex-1 items-end">
                <Text className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold mb-1">
                  Lowest
                </Text>
                <Text style={TABULAR_NUMS} className="text-xl font-bold text-white">
                  {lowest.toLocaleString()} {meta.unit}
                </Text>
              </View>
            </View>

            {/* Goal Achievement */}
            <View className="bg-zinc-900/50 rounded-2xl p-4 flex-row items-center border border-zinc-800 mb-3">
              <View className="w-8 h-8 rounded-full bg-green-500/20 items-center justify-center mr-4 border border-green-500/30">
                <Feather name="check" size={16} color="#22c55e" />
              </View>
              <View className="flex-1">
                <Text className="text-sm text-zinc-400 font-medium">
                  Goal achieved{" "}
                  <Text className="text-white font-bold">
                    {goalsAchieved} / {loggedPoints.length}
                  </Text>{" "}
                  logged day{loggedPoints.length !== 1 ? "s" : ""} (target {goalValue.toLocaleString()} {meta.unit})
                </Text>
              </View>
            </View>

            {/* Daily Fiber Summary Card */}
            <View className="bg-emerald-500/10 rounded-2xl p-4 flex-row items-center justify-between border border-emerald-500/25">
              <View className="flex-1 pr-3">
                <Text className="text-xs font-semibold text-emerald-400 uppercase tracking-wider mb-0.5">
                  Daily Fiber Average
                </Text>
                <Text className="text-sm text-zinc-300">
                  {avgFiber >= 25
                    ? "On track for daily dietary fiber intake"
                    : "Recommended daily benchmark: 25–30g"}
                </Text>
              </View>
              <View className="items-end">
                <Text style={TABULAR_NUMS} className="text-2xl font-bold text-white">
                  {avgFiber}g
                </Text>
                <Text className="text-[10px] text-emerald-400 uppercase">/ day</Text>
              </View>
            </View>
          </Animated.View>
        )}
      </ScrollView>
    </View>
  );
}
