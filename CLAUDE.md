# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Fair Weather Friends (fwf) is a React Native mobile application built with Expo SDK 55. It's a social gardening game where users connect with friends via phone contacts, view weather conditions, plant virtual plants based on weather, harvest plants for points/XP, and take weather-themed selfies.

## Essential Commands

### Development
```bash
npm start              # Start Expo development server
npm run ios           # Run on iOS simulator
npm run android       # Run on Android emulator
npm run web           # Run on web browser
```

### Testing
```bash
npm test              # Run all tests
npm run test:watch    # Run tests in watch mode
npm run test:coverage # Run tests with coverage report
npm run test:services # Run service tests only
npm run test:components # Run component tests only
npm run test:integration # Run integration tests
```

### Code Quality
```bash
npm run lint          # Run ESLint
```

## Architecture Overview

### Tech Stack
- **Frontend**: React Native 0.83.6 with React 19
- **Framework**: Expo SDK 55 with file-based routing (Expo Router)
- **Styling**: NativeWind (Tailwind CSS for React Native)
- **Backend**: PocketBase (SQLite with real-time subscriptions)
- **State Management**: React hooks and PocketBase real-time
- **TypeScript**: Strict mode enabled
- **Testing**: Jest with 80% global coverage threshold (90% for services)

### Key Directories
- `/app/` - Expo Router file-based routing screens
- `/src/components/` - Reusable React components
- `/src/services/` - Core business logic and Supabase interactions
- `/src/utils/` - Utility functions and helpers
- `/src/contexts/` - React context providers
- `/src/__tests__/` - Test suite with comprehensive mocks

### Core Services
- **WeatherService**: Thin client for the server's weather routes. The app never calls OpenWeather; the server fetches OneCall (every 30 min per user, or when they move ~1km) and stores it in `user_weather`
- **PlantService**: Plant lifecycle management (planting, growing, harvesting)
- **ContactsService**: Phone contacts integration and friend matching
- **SelfieService**: Camera and photo filter functionality
- **GardenService**: Garden state and user interactions
- **AchievementService**: XP, levels, and achievement tracking
- **ActivityService**: Garden activity logging

### Database (PocketBase)
Collections: users, user_plants, plants, contacts, harvests, user_selfies, weather_data, city_coordinates, xp_transactions, user_achievements, garden_activities.

PocketBase admin: Configure at your EXPO_PUBLIC_POCKETBASE_URL.

### Server logic (PocketBase hooks)
`pb_hooks/fwf_garden.pb.js` (shared rules in `pb_hooks/lib/fwf.js`) owns the game rules that must be atomic or run without the app open:
- **Weather-driven growth**: `planted_plants.growth_hours` is banked growth as of `growth_updated_at`. It is credited at the garden owner's weather whenever their `weather_condition` changes and by a 15-minute cron, which also refreshes stale weather (needs `OPENWEATHER_API_KEY` on the server) and marks plants mature. The app draws growth as banked hours + time since sync × the owner's current weather bonus (`GrowthService.getGrowthHours`). Keep `lib/fwf.js` and `growthService.ts`/`xpService.ts` rules in step.
- **Weather**: `POST /api/fwf/location` (report location, get own weather + forecast) and `GET /api/fwf/weather?users=` (stored forecasts for self/friends). `OPENWEATHER_BASE_URL` overrides the API host for local testing.
- **Progression (XP only)**: there are no points. Planting is free; a plant needs the planter's level ≥ `plants.unlock_level`; a garden has 3 pots, 4 at the owner's level 5, 5 at level 10; harvesting pays 20 + `harvest_points` XP inside `/harvest`. Rules live in `src/utils/progression.ts` and `pb_hooks/lib/fwf.js` (parity-tested).
- **Routes** (`fwfApi()` in `src/utils/pocketbase.ts`): `POST /api/fwf/plant`, `/harvest`, `/xp`, `/contacts`, `GET /api/fwf/friends`. Use these instead of read-modify-write on points/XP from the client.
- Always filter queries on the server with `pb.filter(...)`; never fetch a whole collection and filter in JS.

### Testing Approach
- Jest with Expo preset; `npm test`. CI (`.github/workflows/ci.yml`) runs lint (errors fail), `npm run typecheck`, Jest, a syntax check of `pb_hooks`/`pb_migrations`, and boots PocketBase with them.
- PocketBase is mocked by `test/mocks/pocketbase.js`: `pb.collection(name)` returns the same mock per collection, so tests set return values and assert on the filters sent. `pb.filter` substitutes params like the SDK.
- `src/__tests__/server/fwfRulesParity.test.ts` loads `pb_hooks/lib/fwf.js` and checks the server's weather bonus, levels and growth match the app's. Update both sides together.
- Hook tests use `renderHook` from `@testing-library/react-native`.

### Important Notes
- Always check existing patterns before adding new code
- Use existing components and utilities rather than creating duplicates
- Follow TypeScript strict mode requirements
- Keep CI green: lint errors, type errors and failing tests block merges
- Never commit sensitive information (API keys, tokens)

## iOS Widgets (Future Feature)

Expo SDK 55 includes `expo-widgets` (alpha) for creating iOS home screen and lock screen widgets.

### Installation
```bash
npx expo install expo-widgets
```

### Configuration (app.json)
```json
{
  "plugins": [
    [
      "expo-widgets",
      {
        "bundleIdentifier": "com.willydennis.fwf.widgets",
        "groupIdentifier": "group.com.willydennis.fwf",
        "widgets": [
          {
            "name": "WeatherWidget",
            "displayName": "FWF Weather",
            "description": "Your weather and garden status",
            "supportedFamilies": ["systemSmall", "systemMedium", "accessoryRectangular"]
          }
        ]
      }
    ]
  ]
}
```

### Widget Sizes
- `systemSmall`, `systemMedium`, `systemLarge` - Home screen
- `accessoryCircular`, `accessoryRectangular`, `accessoryInline` - Lock screen

### Data Sharing
Widgets use App Groups to share data with the main app. Weather and plant data should be written to shared storage for widget access.

### Documentation
- [Expo Widgets Docs](https://docs.expo.dev/versions/latest/sdk/widgets/)
- [Expo Blog: iOS Widgets](https://expo.dev/blog/how-to-implement-ios-widgets-in-expo-apps)