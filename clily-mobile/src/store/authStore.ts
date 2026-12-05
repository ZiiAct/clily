import { Image } from 'react-native';
import { create } from 'zustand';

import { apiClient } from '../api/apiClient';
import { MOCK_AVATAR } from '../mocks/home';
import type { User } from '../types/user.types';

type ApiUser = {
  uid: string;
  username: string;
  email: string;
  role?: string;
};

type AuthResponse = {
  data: ApiUser & {
    idToken: string;
  };
};

type AuthState = {
  user: User | null;
  idToken: string | null;
  login: (username: string, password: string) => Promise<void>;
  register: (input: { username: string; email: string; password: string }) => Promise<void>;
  logout: () => void;
  /** Updates profile fields locally until a profile endpoint is available. */
  updateProfile: (changes: Partial<Pick<User, 'username' | 'email' | 'phone' | 'avatarUrl' | 'language'>>) => Promise<void>;
};

const toUser = (apiUser: ApiUser): User => ({
  id: apiUser.uid,
  username: apiUser.username,
  email: apiUser.email,
  // A bundled photo stands in for the uploaded avatar URL the API will return.
  avatarUrl: Image.resolveAssetSource(MOCK_AVATAR)?.uri ?? null,
  language: 'id',
  xp: 50,
  title: 'Kontributor Aktif',
  xpToNext: 150,
});

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  idToken: null,
  login: async (username, password) => {
    const response = await apiClient.post<AuthResponse>('/api/auth/login', {
      username,
      password,
    });
    set({
      user: toUser(response.data.data),
      idToken: response.data.data.idToken,
    });
  },
  register: async ({ username, email, password }) => {
    await apiClient.post('/api/auth/register', { username, email, password });
    try {
      await get().login(username, password);
    } catch (error) {
      const reason = error instanceof Error ? ` ${error.message}` : '';
      throw new Error(`Akun berhasil dibuat, tetapi login otomatis gagal. Silakan masuk secara manual.${reason}`);
    }
  },
  logout: () => set({ user: null, idToken: null }),
  updateProfile: async (changes) => {
    set((state) => (state.user ? { user: { ...state.user, ...changes } } : state));
  },
}));
