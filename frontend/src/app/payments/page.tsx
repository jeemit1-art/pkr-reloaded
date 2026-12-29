'use client';

import {Suspense} from 'react';
import GameNightPayments from '@/components/GameNightPayments';
import './payment-workspace.css';

export default function PaymentsPage(){
 return <Suspense fallback={<main className="pkr-payment-hub" aria-label="Payments"><p role="status">Loading payments…</p></main>}>
  <GameNightPayments/>
 </Suspense>;
}
