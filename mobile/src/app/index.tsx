import { Redirect } from 'expo-router';

import { useApp } from '@/state/app';

/** Sends everyone to their own part of the app: the role comes from the gateway at sign-in. A guest gets the patient's. */
export default function Index() {
  const { session } = useApp();
  if (!session) return <Redirect href="/welcome" />;
  if (session.role === 'doctor') return <Redirect href="/doctor" />;
  if (session.role === 'manager') return <Redirect href="/manager" />;
  return <Redirect href="/patient" />;
}
