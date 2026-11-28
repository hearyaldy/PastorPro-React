// Test-only entry: all Firebase access is redirected before the app is imported.
import config from '../../firebase-applet-config.json';
import { connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { connectFirestoreEmulator } from 'firebase/firestore';

if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Local emulator fixture only');
config.projectId = 'demo-pastorpro-sync';
config.apiKey = 'demo-mobile-fixture-key';
config.authDomain = 'localhost';
const { auth, db } = await import('../../src/lib/firebase');
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8088);
const role = new URLSearchParams(location.search).get('role') || 'super';
if (!['super', 'pastor', 'union', 'guest'].includes(role)) throw new Error('Unknown fixture account');
if (role !== 'guest') await signInWithEmailAndPassword(auth, `${role}@mobile.example.com`, 'Demo-mobile-only-123');
await import('../../src/main');
