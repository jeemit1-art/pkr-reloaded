'use client';
import {useSyncExternalStore} from 'react';
import {hasAuthSession,subscribeAuthSession} from '@/lib/api';

// Subscribe to the presence of the actual stored access credential, not a
// second mutable session flag. Server rendering stays unauthenticated until
// hydration; same-document recovery and sign-out are immediately observable.
const serverSnapshot=()=>false;
export function useAuthSession():boolean {
 return useSyncExternalStore(subscribeAuthSession,hasAuthSession,serverSnapshot);
}
