import { Linking, Platform } from 'react-native';

type AsyncStorageLike = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

function getAsyncStorage(): AsyncStorageLike | null {
  try {
    // Lazy-require so test environments without the native module don't crash at import time.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-async-storage/async-storage');
    return (mod?.default ?? mod) as AsyncStorageLike;
  } catch {
    return null;
  }
}

const STORAGE_KEY = 'daily_utility_review_prompt_v1';
const MIN_LAUNCHES = 5;
const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const ANDROID_PACKAGE = 'com.svkarthi.dailyutility';
const PLAY_MARKET_URL = `market://details?id=${ANDROID_PACKAGE}`;
const PLAY_WEB_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;

export type ReviewPromptState = {
  launchCount: number;
  lastPromptAt: number | null;
  dismissedForever: boolean;
};

const DEFAULT_STATE: ReviewPromptState = {
  launchCount: 0,
  lastPromptAt: null,
  dismissedForever: false,
};

export async function loadReviewState(): Promise<ReviewPromptState> {
  try {
    const storage = getAsyncStorage();
    if (!storage) return { ...DEFAULT_STATE };
    const raw = await storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<ReviewPromptState>;
    return {
      launchCount: typeof parsed.launchCount === 'number' ? parsed.launchCount : 0,
      lastPromptAt: typeof parsed.lastPromptAt === 'number' ? parsed.lastPromptAt : null,
      dismissedForever: Boolean(parsed.dismissedForever),
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

async function saveReviewState(state: ReviewPromptState): Promise<void> {
  try {
    const storage = getAsyncStorage();
    if (!storage) return;
    await storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Non-critical preference — ignore storage write errors.
  }
}

/**
 * Increments the app launch counter and returns whether the gentle rating
 * prompt should be shown right now. Only triggers on mobile (Android/iOS).
 */
export async function recordLaunchAndShouldPrompt(nowMs: number = Date.now()): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const state = await loadReviewState();
  const next: ReviewPromptState = { ...state, launchCount: state.launchCount + 1 };
  await saveReviewState(next);

  if (next.dismissedForever) return false;
  if (next.launchCount < MIN_LAUNCHES) return false;
  if (next.lastPromptAt !== null && nowMs - next.lastPromptAt < COOLDOWN_MS) return false;
  return true;
}

export async function snoozeReviewPrompt(nowMs: number = Date.now()): Promise<void> {
  const state = await loadReviewState();
  await saveReviewState({ ...state, lastPromptAt: nowMs });
}

export async function dismissReviewPromptForever(): Promise<void> {
  const state = await loadReviewState();
  await saveReviewState({ ...state, dismissedForever: true, lastPromptAt: Date.now() });
}

/**
 * Opens the Google Play listing (falling back to the HTTPS Play Store page)
 * and marks the prompt as completed so it never nags the user again.
 */
export async function openStoreReview(): Promise<void> {
  await dismissReviewPromptForever();
  try {
    const canOpenMarket = await Linking.canOpenURL(PLAY_MARKET_URL);
    await Linking.openURL(canOpenMarket ? PLAY_MARKET_URL : PLAY_WEB_URL);
  } catch {
    try {
      await Linking.openURL(PLAY_WEB_URL);
    } catch {
      // Ignore if device has no browser or Play Store available.
    }
  }
}
