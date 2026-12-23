'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { api, DEVICE, type BatchT, type FileT } from './api';
import type { Settings } from '@/shared/settings';

type Toast = { id: number; text: string; kind: 'info' | 'good' | 'bad'; action?: { label: string; run: () => void } };
export const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
let n = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const id = ++n;
  useToasts.setState((s) => ({ list: [...s.list.slice(-3), { id, text, kind, action }] }));
  setTimeout(() => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) })), kind === 'bad' ? 8000 : 5000);
}
export const oops = (e: unknown) => toast((e as Error).message, 'bad');

/** Files handed from one screen to the next, for example from the dashboard to a tool. */
export const useTray = create<{ files: FileT[] }>(() => ({ files: [] }));
export const hand = (files: FileT[]) => useTray.setState({ files });

export type System = { worker: { online: boolean; engines: Record<string, boolean>; langs: string[]; isolated: boolean }; mail: boolean; scanner: boolean; storage: string; tsa: boolean; appUrl: string; maxFileMb: number };
export const useSystem = () => useQuery<System>({ queryKey: ['system'], queryFn: () => api('/system'), refetchInterval: DEVICE ? false : 30_000 }).data;
export const useSettings = () => useQuery<Settings>({ queryKey: ['settings'], queryFn: () => api('/system/settings'), staleTime: 60_000 }).data;
export function useSaveSettings() {
  const q = useQueryClient();
  return async (p: Partial<Settings>) => {
    q.setQueryData<Settings>(['settings'], (o) => (o ? { ...o, ...p } : o));
    try {
      q.setQueryData(['settings'], await api('/system/settings', 'PATCH', p));
    } catch (e) {
      oops(e);
      void q.invalidateQueries({ queryKey: ['settings'] });
    }
  };
}
export const useActive = () => useQuery<BatchT[]>({ queryKey: ['active'], queryFn: () => api('/jobs/active'), refetchInterval: (q) => (q.state.data?.length ? 1200 : 5000) }).data ?? [];
export function applyTheme(t: string) {
  try { localStorage.setItem('orbit-theme', t); } catch { /* private browsing */ }
  document.documentElement.classList.toggle('dark', t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches));
}
