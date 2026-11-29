// Test-only entry: all Firebase access is redirected before the app is imported.
import config from '../../firebase-applet-config.json';
import { connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { connectFirestoreEmulator } from 'firebase/firestore';

if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Local emulator fixture only');
config.projectId = 'demo-pastorpro-sync';
config.apiKey = 'demo-mobile-fixture-key';
config.authDomain = 'localhost';
// Conditional first creates use REST rather than the Firestore SDK transport.
// Keep those requests inside the same demo emulator as every other fixture write.
const fixtureFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.hostname === 'firestore.googleapis.com') {
    if (!url.pathname.startsWith('/v1/projects/demo-pastorpro-sync/')) throw new Error('Fixture REST access must use the demo project');
    url.protocol = 'http:'; url.hostname = '127.0.0.1'; url.port = '8088';
    return fixtureFetch(url, init);
  }
  return fixtureFetch(input, init);
};
const { auth, db } = await import('../../src/lib/firebase');
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8088);
const { getFunctions, connectFunctionsEmulator } = await import('firebase/functions');
connectFunctionsEmulator(getFunctions(db.app, 'asia-southeast1'), '127.0.0.1', 5008);
const role = new URLSearchParams(location.search).get('role') || 'super';
if (!['super', 'pastor', 'union', 'treasurer', 'unassigned', 'mission-admin', 'guest'].includes(role)) throw new Error('Unknown fixture account');
if (role !== 'guest') await signInWithEmailAndPassword(auth, `${role}@mobile.example.com`, 'Demo-mobile-only-123');
await import('../../src/main');
