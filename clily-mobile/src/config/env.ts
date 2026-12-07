import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Catatan Konektivitas Android ke Backend Lokal:
 * - Jika `EXPO_PUBLIC_API_URL` diatur di `.env`, nilai itu diprioritaskan.
 * - Jika tidak diatur, pada Expo Go otomatis mengambil IP host Metro Bundler (mis. `192.168.1.x:3000`).
 * - Fallback terakhir: `10.0.2.2:3000` untuk Android Emulator dan `localhost:3000` untuk iOS/Web.
 */
function resolveDefaultHost(): string {
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:3000`;
    }
  }

  return (
    Platform.select({
      android: 'http://10.0.2.2:3000',
      ios: 'http://localhost:3000',
      default: 'http://localhost:3000',
    }) || 'http://localhost:3000'
  );
}

export const ENV = {
  API_BASE_URL: (process.env.EXPO_PUBLIC_API_URL || '').trim() || resolveDefaultHost(),
  API_TIMEOUT_MS: 30000, // 30 detik karena proses scan AI Gemini + BugGuide membutuhkan waktu
  WINDY_MAP_API_KEY: (process.env.EXPO_PUBLIC_WINDY_MAP_API_KEY || '').trim() || null,
};
