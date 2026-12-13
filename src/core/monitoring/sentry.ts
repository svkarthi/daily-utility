import * as Sentry from '@sentry/react-native';

let initialized = false;

export function getSentryDsn(): string {
  return (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim();
}

export function isMonitoringEnabled(): boolean {
  return initialized;
}

export function initMonitoring(): void {
  if (initialized) return;
  const dsn = getSentryDsn();
  if (!dsn) return;

  try {
    Sentry.init({
      dsn,
      tracesSampleRate: 0.2,
      enableNativeFramesTracking: true,
    });
    initialized = true;
  } catch {
    // Never crash the app if telemetry fails to initialize.
  }
}

export function captureError(error: unknown, context?: string): void {
  const err = error instanceof Error ? error : new Error(String(error));
  if (initialized) {
    try {
      Sentry.captureException(err, context ? { tags: { context } } : undefined);
    } catch {
      // Ignore telemetry transport errors.
    }
  } else if (__DEV__) {
    console.warn(`[DailyUtility${context ? `:${context}` : ''}]`, err.message);
  }
}
