<div align="center">

# 🍛 NutriTrack AI

**AI-powered nutrition tracking built for the way India eats.**

Log meals by photo, Hinglish voice, nutrition label, barcode, or manual search. Confirm real-world portions such as a katori of dal or two rotis, then track your daily nutrition.

![Version](https://img.shields.io/badge/version-1.0.0-16a34a?style=flat-square) ![Expo](https://img.shields.io/badge/Expo-SDK_55-000020?style=flat-square&logo=expo) ![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript) ![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?style=flat-square&logo=supabase) ![Vitest](https://img.shields.io/badge/Tests-Vitest-6E9F18?style=flat-square&logo=vitest)

[Features](#features) · [Architecture](#architecture) · [Technology](#technology-stack) · [Getting started](#getting-started) · [Testing](#testing)

</div>

## The problem

Logging Indian meals is often difficult in nutrition trackers built around packaged foods, Western serving sizes, and English-only search. Home-cooked recipes and mixed plates also make it difficult for AI to estimate calories directly from a photo.

NutriTrack AI makes food logging more practical by combining multimodal input with Indian food-composition data, editable portion sizes, and a database-first nutrition engine. The aim is to make a meal as easy to log as saying **"aaj lunch mein 2 roti aur sabzi thi."**

## Features

| Feature | What it does |
| --- | --- |
| 📷 **Photo logging** | Capture a meal or choose a gallery image; identify multiple foods and confirm portions before saving. |
| 🎙️ **Hinglish voice logging** | Transcribe a spoken meal description with Whisper and extract foods and quantities with an LLM. |
| 🏷️ **Nutrition label & barcode scan** | Extract label values with on-device ML Kit OCR or look up packaged products using OpenFoodFacts. |
| 🔎 **Search & custom food** | Search nutrition catalogs by food names and local aliases, adjust servings, and create custom entries. |
| 🍽️ **Indian portions** | Use serving sizes from the Indian Nutrient Databank (INDB), supported by familiar portion defaults. |
| 📊 **Nutrition dashboard** | Track calories, protein, carbohydrates, fats, fiber, and available sugar/sodium values; review meal history and weekly/monthly trends. |
| 🎯 **Personalized goals** | Calculate estimated calorie and macro targets with Mifflin–St Jeor BMR, activity multipliers, target timeline and built-in guardrails. |
| ⭐ **Quick logging** | Save favorite foods, copy yesterday’s meals, and reuse recognized meal patterns. |
| 🔄 **Offline resilience** | Cache query results locally and queue meal entries for synchronization when connectivity returns. Cloud AI recognition still needs an internet connection. |
| 🔔 **Reminders & account controls** | Schedule local reminders, export account data, and request account deletion through the app. |

## Architecture

```mermaid
flowchart TD
    A["React Native / Expo app"] --> B["Photo or voice input"]
    A --> C["Label OCR / barcode / manual search"]
    B --> D["Supabase Edge Function: food-detect"]
    D --> E["Groq / OpenRouter: vision, transcription, parsing"]
    E --> D
    D --> F["Nutrition resolution: PostgreSQL"]
    F --> G["Editable food and serving confirmation"]
    C --> G
    G --> H["Meal logging RPC + daily nutrition summary"]
    H --> I["Dashboard, history and trends"]
    G --> J["Local offline queue"]
    J -->|"Reconnect"| H
```

### Key engineering decisions

- **Database-first nutrition:** AI primarily identifies food and parses quantities; nutrition is resolved against reference data where possible. OpenFoodFacts and AI-generated estimates can serve as fallbacks for unmatched foods. The app tracks food source and lets users confirm or correct portions rather than treating every estimate as exact.
- **Indian food catalog:** IFCT and INDB records supply Indian foods, aliases, serving units and weights. USDA data provides broader coverage. PostgreSQL trigram indexing supports fuzzy food-name search; the import pipeline validates nutrient ranges and energy consistency.
- **Reliable meal logging:** TanStack Query persistence and a user-scoped AsyncStorage queue support offline logging of available food data. PostgreSQL RPCs handle meal items and daily nutrition summaries.
- **AI service reliability:** Server-side provider routing, timeouts, fallback handling and per-user daily detection quotas keep AI calls controlled.
- **Privacy and access:** Supabase Auth, row-level security policies, native secure session storage, server-side provider credentials and authenticated Edge Functions separate user data from the AI service. Account export, deletion and consent/disclaimer flows are included.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Mobile | React Native 0.83, Expo SDK 55, React 19, TypeScript |
| UI & motion | NativeWind, Reanimated, Gesture Handler, SVG, Expo Haptics |
| State & offline | TanStack React Query, query persistence, AsyncStorage, NetInfo |
| Backend | Supabase Auth, PostgreSQL, Edge Functions, RLS, RPCs |
| AI | Groq Llama 4 Scout, Whisper Large v3, Llama text models, OpenRouter fallback |
| On-device & product data | ML Kit OCR, Expo Camera, Expo Audio, OpenFoodFacts |
| Nutrition datasets | IFCT, INDB, USDA FoodData Central |
| Testing | Vitest, TypeScript type checking |

## Getting started

The repository contains the mobile application and backend configuration. You need your own Supabase project and provider credentials for a full connected setup.

### 1. Install the app dependencies

Use a Node.js version compatible with Expo SDK 55, npm and the Android/iOS native development toolchain. Install the Supabase CLI for backend setup.

```bash
git clone https://github.com/PriyanshuKr-2027/Nutritrack-AI.git
cd Nutritrack-AI/NutriTrackAI
npm ci
cp .env.example .env
```

On Windows PowerShell, the last command is `Copy-Item .env.example .env`.

Edit `NutriTrackAI/.env`:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Only the public Supabase project URL and anon key belong in the client configuration. Keep service-role credentials and AI provider secrets out of `.env` files bundled with the mobile app.

### 2. Configure the backend

From the repository root (`Nutritrack-AI`), link a dedicated development Supabase project, review/apply the included migrations, and deploy the functions:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy food-detect
supabase functions deploy delete-account
```

Configure the provider keys you are authorized to use as **Edge Function secrets**, following [the environment template](NutriTrackAI/.env.example). The food detection function requires configured providers for cloud AI features; keys and quotas depend on your service plan.

### 3. Load nutrition data

The full reference nutrition datasets are not bundled in the repository. Use your authorized dataset copies and the provided preparation/import scripts:

- [Prepare Indian food catalog](NutriTrackAI/scripts/prepare_indian_foods.py): validate and normalize IFCT/INDB inputs, including serving metadata and local aliases.
- [Seed Indian foods](NutriTrackAI/scripts/seed_indian_foods.js): import the prepared JSON into the Supabase food catalog.
- [Seed USDA foods](NutriTrackAI/scripts/seed_usda_foods.js): import supported FoodData Central JSON files.

See the usage comments in each script. Use a service-role key only in a trusted local admin environment for data import, never in the app.

### 4. Run the mobile app

From `NutriTrackAI/`:

```bash
npm run android
# Or on macOS with Xcode:
npm run ios
```

Native camera, microphone, barcode, and ML Kit OCR flows should be evaluated in a native build on a supported device. The project also exposes `npm start` and `npm run web` for development; web does not support every native feature.

## Testing

From the mobile app directory:

```bash
npm run typecheck
npm test
```

The [Vitest suite](NutriTrackAI/__tests__) covers nutrition calculation and lookup, portion defaults, OCR parsing, date utilities, food visuals, validation, offline queueing and meal-cache logic. Native hardware and live provider integrations need separate device testing.

## Repository structure

```text
Nutritrack-AI/
├── NutriTrackAI/
│   ├── App.tsx           # Mobile app entry and composition
│   ├── components/       # Screens and user flows
│   ├── lib/              # Nutrition, auth, offline sync, data access
│   ├── scripts/          # Data preparation and seeding
│   └── __tests__/        # Vitest unit tests
├── supabase/
│   ├── functions/        # Food detection and account deletion
│   └── migrations/       # Schema, indexes, RLS and RPCs
├── docs/                 # Privacy and account deletion pages
├── Documentation/        # Original product and engineering design docs
└── README.md
```

## Design documents & privacy

- [Product requirements](Documentation/PRD_v3.md) · [Technical requirements](Documentation/TRD_v4.md) · [Technical design](Documentation/TDD_v2.md)
- [Architecture decisions](Documentation/ARCHITECTURE_v3_3.md) · [Original implementation plan](Documentation/IMPLEMENTATION_PLAN.md)
- [Privacy policy](docs/privacy.html) · [Account deletion information](docs/delete-account.html)

The design documents describe earlier planning decisions; the current source code and this README take precedence for implementation details.

> **Disclaimer:** NutriTrack AI is a nutrition and fitness logging tool, not a medical device. Food recognition and nutrient values are estimates that depend on the data source and portion accuracy. It does not provide medical advice.

## Author & license

Developed by [Priyanshu Kumar](https://github.com/PriyanshuKr-2027). This project is proprietary.

<div align="center">
  <b>Built for India 🇮🇳 · Powered by AI · Grounded in nutrition data</b>
</div>
