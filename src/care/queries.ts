// Phase 4 data: notices, support requests and call-backs.
import { useCallback } from 'react';
import type { Consult, Notice, ProblemCase } from '../contract/portal';
import { api } from '../api/client';
import { invalidate, useResource } from '../data/store';
import { useSession } from '../session/session';

export function useNotices() {
  const { state } = useSession();
  const on = state.status === 'signed-in';
  return useResource<{ notices: Notice[]; unread: number }>(on ? 'notices:list' : null, useCallback(async (signal) => { const r = await api('GET /notices', { signal }); return { notices: r.notices, unread: r.unread }; }, []), 30_000);
}
export const refreshNotices = () => invalidate('notices:');

export type CaseView = ProblemCase & { title: string };
export function useCases() {
  return useResource<CaseView[]>('support:list', useCallback(async (signal) => (await api('GET /support', { signal })).cases, []), 15_000);
}
export function useCase(id: string | undefined) {
  return useResource<CaseView>(id ? `support:${id}` : null, useCallback(async (signal) => (await api('GET /support/:id', { signal, params: { id: id! } })).case, [id]), 10_000);
}
export const refreshCases = () => { invalidate('support:'); invalidate('notices:'); };

export function useConsults() {
  return useResource<Consult[]>('consults:list', useCallback(async (signal) => (await api('GET /consults', { signal })).consults, []), 15_000);
}
export function useConsult(id: string | undefined, k: string | null) {
  return useResource<Consult>(id ? `consults:${id}` : null, useCallback(async (signal) => (await api('GET /consults/:id', { signal, params: { id: id! }, query: k ? { k } : {} })).consult, [id, k]), 10_000);
}
export const refreshConsults = () => { invalidate('consults:'); invalidate('notices:'); };
