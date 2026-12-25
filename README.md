<p align="center">
  <img src="https://img.shields.io/badge/Expo-SDK_55-blue?style=for-the-badge&logo=expo" />
  <img src="https://img.shields.io/badge/React_Native-0.83.2-61dafb?style=for-the-badge&logo=react" />
  <img src="https://img.shields.io/badge/Backend-Supabase-3ecf8e?style=for-the-badge&logo=supabase" />
  <img src="https://img.shields.io/badge/AI-Groq_%7C_OpenRouter-orange?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Tests-Vitest_18_passing-6e9f18?style=for-the-badge&logo=vitest" />
</p>

# NutriTrack AI

**Nutrition tracking built for Indian food.** Snap a photo, speak in Hinglish, scan a nutrition label or barcode, or search manually. AI handles food names; the database provides nutrition values and you confirm portions before logging.

> _"1 katori dal, 2 rotis, aadha plate biryani"_ — built for how Indians actually eat.

---

## Why This Exists

Most calorie trackers lean on Western food databases and packaged barcodes. Home-cooked dals, curries, sabzis, and street food either aren't there or take too long to log by hand. Asking a vision model to guess calories from a 2D photo produces confident-sounding hallucinations.

NutriTrack AI splits the job cleanly:
1. **AI identifies food names and approximate portions** (photo or Hinglish voice).
2. **PostgreSQL returns per-100g nutrition** from IFCT, USDA, community `ai_generated_foods`, or OpenFoodFacts.
3. **You confirm portions with sliders**, and the app calculates totals deterministically.

---

## Features

- **Photo Logging** — Detects multiple items on a plate (including thalis), shows step indicators, and routes through `MultiItemConfirmView` so you can adjust portions, add items, or replace items before saving.
- **Voice Logging (Hinglish)** — Records with `expo-audio`, transcribes with Whisper Large v3 (`language=hi`), and parses Hindi quantities (`ek`, `do`, `aadha`, `thoda sa`) using Llama 3.1 8B.
- **Label Scan (On-Device OCR)** — Uses `rn-mlkit-ocr` (Google ML Kit) to pull calories, protein, carbs, fat, and fiber directly from a nutrition label. Zero API calls; works offline.
- **Barcode Scanning** — Enabled through `expo-camera` (`barcodeScannerEnabled: true`) and `lib/barcodeScanner.ts` with OpenFoodFacts lookup.
- **Manual Search, Favorites & Yesterday** — Trigram-indexed search across `ifct_foods`, `usda_foods`, `ai_generated_foods`, and `custom_foods`, plus starred favorites, one-tap yesterday meal re-logging, multi-add, and custom food creation.
- **Dashboard, History, Trends & Streaks** — Daily calorie ring, macro bars (Protein, Carbs, Fat, **Fiber**), streak tracking (`StreakScreen`), day-by-day detail views, meal detail views, and 7/30-day trends.
- **Smart Goal Calculation** — Pure functions in `lib/nutritionCalc.ts` using **Mifflin-St Jeor** BMR, activity multipliers, target-week-aware deficits/surpluses, 2g/kg protein, 25% fat, and safety caps (max 1,000 kcal deficit / 500 kcal surplus).
- **Meal Cache** — Spots repeated eating patterns (≥3 occurrences within ±1.5 hours) and suggests your usual meal on confirmation.
- **Offline Support** — Persists TanStack Query cache in AsyncStorage (`lib/queryPersistence.ts`), monitors connectivity (`lib/useNetInfo.ts`), and queues offline meal writes for retry (`lib/offlineQueue.ts`).
- **Notifications, Compliance & Account Deletion** — Local meal reminders (`expo-notifications`), a mandatory `MedicalDisclaimerModal` (`lib/compliance.ts`), and a `delete-account` Supabase Edge Function for full cascade cleanup.

---

## Architecture

```
┌────────────────────────────────────────────────────────────────┐
│                  NutriTrackAI (Expo SDK 55)                    │
│                                                                │
│  CameraView   VoiceRecordView   ScanLabelView   SearchFoodView │
│      │              │                 │               │        │
│  ┌───▼──────────────▼────┐     ┌──────▼────┐    ┌─────▼─────┐  │
│  │  offlineQueue +       │     │ ML Kit    │    │ Supabase  │  │
│  │  queryPersistence +   │     │ OCR +     │    │ Postgres  │  │
│  │  mealCache            │     │ Barcode   │    │ (RLS+RPC) │  │
│  └──────────┬────────────┘     └───────────┘    └───────────┘  │
└─────────────┼──────────────────────────────────────────────────┘
              │ HTTPS (Supabase JWT)
┌─────────────▼──────────────────────────────────────────────────┐
│        Supabase Edge Function: food-detect                     │
│                                                                │
│  Photo mode:  Round-robin Groq ×4 (Llama 4 Scout)              │
│               → OpenRouter backup (Qwen3-VL free)              │
│  Voice mode:  Groq Whisper Large v3 → Groq Llama 3.1 8B        │
│  Auto-add:    OpenFoodFacts API → Groq Llama 70B               │
│  Rate limit:  60 detections/user/day (atomic RPC)              │
│                                                                │
│  Companion Edge Function: delete-account                       │
│  Deletes auth user + cascades all user tables                  │
└────────────────────────────────────────────────────────────────┘
```

All API keys stay in Supabase Edge Function secrets — never in the app bundle.

---

## AI Models & Budgets (`food-detect`)

| Role | Model | Provider | Configured Daily Budget |
| --- | --- | --- | --- |
| **Vision Detector** | `meta-llama/llama-4-scout-17b-16e-instruct` | Groq ×4 | 950 / account (3,800 total) |
| **Vision Backup** | `qwen/qwen3-vl:free` | OpenRouter | 180 |
| **Voice Transcriber** | `whisper-large-v3` | Groq ×4 | ~8,000 provider quota |
| **Voice Parser** | `llama-3.1-8b-instant` | Groq ×4 | ~57,600 provider quota |
| **Nutrition Fallback** | Llama 70B + OpenFoodFacts | Groq / OFF | Fallback only (cached to DB) |
| **Label OCR** | Google ML Kit (`rn-mlkit-ocr`) | On-device | Unlimited (offline) |

**Guardrails in `supabase/functions/food-detect/index.ts`:**
- Per-user limit: `60` AI detections/day via atomic RPC
- Timeouts: `4.5s` vision attempt (up to 3 attempts), `4.0s` text attempt, `3.0s` OpenFoodFacts
- Max payloads: `14,000,000` base64 chars (~10 MB JPEG) for images, `7,000,000` base64 chars (~5 MB) for audio

---

## Tech Stack

| Layer | Package / Tool |
| --- | --- |
| **Runtime** | Expo `~55.0.5`, React `19.2.0`, React Native `0.83.2`, TypeScript `~5.9.2` |
| **Styling & Motion** | NativeWind `^4.2.2`, Tailwind CSS `^3.3.2`, Reanimated `4.2.1`, Gesture Handler `~2.30.0`, Haptics |
| **Icons** | `@expo/vector-icons`, `lucide-react-native` |
| **State & Caching** | React hooks + TanStack React Query `^5.90.21` persisted to AsyncStorage |
| **Backend** | Supabase (`@supabase/supabase-js ^2.93.3`, Auth, Postgres, Edge Functions, RLS) |
| **Media & Device** | `expo-camera`, `expo-audio`, `expo-image-manipulator`, `expo-image-picker`, `expo-file-system`, `expo-notifications`, `expo-secure-store`, `rn-mlkit-ocr` |
| **Testing** | Vitest `^5.1.2` (`npm test` — 6 test files, 18 tests) |

*(Note: `package.json` includes `"overrides": { "expo-font": "~55.0.4" }` to prevent `@expo/vector-icons@15.1.1` from pulling `expo-font@58.x`, which breaks SDK 55 Android Gradle autolinking.)*

---

## Database & Migrations

Priority order for food lookup:
1. `ifct_foods` — Pre-seeded Indian foods with local aliases, INDB serving sizes (`serving_unit`, `serving_weight_g`), and GIN trigram index on `search_text`
2. `usda_foods` — General food database
3. `ai_generated_foods` — Community cache populated by OpenFoodFacts or LLM fallback
4. `custom_foods` — User-created entries (RLS scoped)

Core user tables (all protected by Row Level Security): `profiles`, `meals`, `meal_items` (includes `fiber_g`, optional `sugar_g`/`sodium_mg`), `label_nutrients`, `favorites`, `api_daily_usage`, and per-user daily quota tracking.

Recent migrations in `supabase/migrations/`:
- `20261217180000_sync_app_fixes.sql`
- `20261217190000_dedupe_and_add_indian_source_meta.sql`
- `20261218100000_upgrade_servings_fiber_favorites_limits.sql`

---

## Screens & Navigation

`NutriTrackAI/App.tsx` drives a flow state machine via `lib/useAppNavigation.ts` (`camera | voice | label | manual | null`) and `lib/useMealLogger.ts`.

| Area | Components |
| --- | --- |
| **Auth & Onboarding** | `LoginView`, `SignUpView`, `ForgotPasswordView`, `CombinedOnboardingFlow`, `MedicalDisclaimerModal` |
| **Main Tabs** | `DashboardView`, `HistoryView`, `TrendsView`, `ProfileView`, `BottomNav` |
| **Details & Streaks** | `DayDetailView`, `MealDetailView`, `StreakScreen` |
| **Photo Flow** | `CameraView` → `ScanningView` → `MultiItemConfirmView` → `FinalResultsView` |
| **Voice Flow** | `VoiceRecordView` → `MultiItemConfirmView` → `FinalResultsView` |
| **Label Flow** | `ScanLabelView` → `LabelResultView` → `FinalResultsView` |
| **Manual Flow** | `SearchFoodView` → `EditEntryView` / `CreateCustomFoodView` → `FinalResultsView` |
| **Shared UI** | `CircularProgress`, `MealItem`, `FoodCategoryBadge`, `ImageWithFallback`, `SkeletonLoaders`, `StateView`, `ErrorBoundary`, `ErrorModal`, `ErrorToast` |

---

## Getting Started

### Prerequisites

- Node.js 18+ (tested on v22.15.0)
- Supabase project + CLI
- Groq API keys (×4 free tier) + OpenRouter API key (free tier)
- For Android native builds: JDK 17, Android SDK, and an AVD (e.g. `Pixel_6a`)

### Setup & Commands

```bash
cd NutriTrackAI

# 1. Install dependencies (keeps expo-font pinned for SDK 55 Android builds)
npm install

# 2. Configure environment
cp .env.example .env
# Fill in EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY

# 3. Set Supabase Edge Function secrets and deploy functions (from repo root)
cd ..
supabase secrets set GROQ_KEY_1=gsk_xxxx GROQ_KEY_2=gsk_xxxx GROQ_KEY_3=gsk_xxxx GROQ_KEY_4=gsk_xxxx OPENROUTER_KEY=sk-or-xxxx
supabase functions deploy food-detect
supabase functions deploy delete-account

# 4. Run checks & tests
cd NutriTrackAI
npm run typecheck
npm test

# 5. Start the app
npm run web            # Expo web (http://localhost:8081)
npx expo start         # Dev server / Expo Go
npx expo run:android   # Native Android build & install
```

### Environment Variables

```env
# Client (safe in bundle — public by Supabase design)
EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJxxx
EXPO_PUBLIC_PRIVACY_POLICY_URL=https://your-site/privacy

# Edge Function secrets (server-side only)
GROQ_KEY_1=gsk_xxxx
GROQ_KEY_2=gsk_xxxx
GROQ_KEY_3=gsk_xxxx
GROQ_KEY_4=gsk_xxxx
OPENROUTER_KEY=sk-or-xxxx
```

---

## Known Issues

- **Web FAB styling:** In `DashboardView.tsx`, `AnimatedPressable` (`Animated.createAnimatedComponent(Pressable)`) drops NativeWind `className` layout/background styles on `react-native-web`, hiding the green `+` FAB button on web and stacking `FabAction` labels vertically. Native Android/iOS styles behave differently; moving those rules to explicit `style` objects fixes web.
- **SDK 55 patch drift:** Expo CLI warns that several `expo-*` packages and `react-native` (`0.83.2` vs `0.83.10`) have newer SDK 55 patch releases available.

---

## Project Structure

```
Nutritrack-AI-main/
├── NutriTrackAI/                 # Active Expo SDK 55 app
│   ├── App.tsx                   # App shell, auth/onboarding/disclaimer gates, flow router
│   ├── components/               # 32 UI screens & shared components
│   ├── lib/                      # 23 modules (supabase, offlineQueue, queryPersistence, nutritionCalc, etc.)
│   ├── scripts/                  # Food dataset preparation & seeding scripts
│   ├── __tests__/                # 6 Vitest suites (18 tests)
│   ├── android/                  # Generated native Android project (via expo prebuild)
│   ├── package.json              # Dependencies + expo-font ~55.0.4 override
│   └── vitest.config.mjs
├── supabase/
│   ├── functions/
│   │   ├── food-detect/          # Photo, voice, and nutrition lookup router
│   │   └── delete-account/       # Authenticated user deletion + cascade cleanup
│   ├── migrations/               # SQL schema, RLS, trigram search, INDB servings, fiber, favorites
│   ├── config.toml
│   └── seed.sql
├── Documentation/                # PRD, TRD, TDD, Architecture ADRs, Agents, Prompts, Play Store Compliance
├── Reference/
│   └── NUTRITION_CALC.md         # BMR/TDEE/macro formulas & worked examples
├── docs/                         # Brand guides & storytelling notes
└── README.md
```

---

## Documentation Index

| Document | Status / Description |
| --- | --- |
| [ARCHITECTURE.md](Documentation/ARCHITECTURE.md) | Architecture Decision Records (12 ADRs + Dec 2026 implementation update) |
| [PRD.md](Documentation/PRD.md) | Product Requirements — flows, goals, and shipped feature status |
| [TRD.md](Documentation/TRD.md) | Technical Requirements — provider routing, budgets, DB schema, Edge Functions |
| [TDD.md](Documentation/TDD.md) | Technical Design — screen inventory, flow state machine, offline/cache modules |
| [AGENTS.md](Documentation/AGENTS.md) | AI agents configuration, limits, and failover behavior |
| [ai_prompts.md](Documentation/ai_prompts.md) | Exact prompts synced with `supabase/functions/food-detect/index.ts` |
| [IMPLEMENTATION_PLAN.md](Documentation/IMPLEMENTATION_PLAN.md) | Original 14-module build guide |
| [PLAY_STORE_COMPLIANCE.md](Documentation/PLAY_STORE_COMPLIANCE.md) | Play Store privacy, disclaimer, and account-deletion notes |
| [NUTRITION_CALC.md](Reference/NUTRITION_CALC.md) | Pure-function calculation formulas & worked examples |

---

## License

Private and proprietary.
