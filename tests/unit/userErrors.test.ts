import assert from 'node:assert/strict';
import { test } from 'node:test';
import { userErrorMessage } from '../../src/lib/userErrors';

test('sign-in errors explain recovery without revealing account existence or SDK codes', () => {
  const message = userErrorMessage({ code: 'auth/invalid-credential', message: 'Firebase: Error (auth/invalid-credential).' });
  assert.match(message, /Check your email and password/);
  for (const code of ['auth/wrong-password', 'auth/user-not-found']) assert.equal(userErrorMessage({ code }), message);
  assert.equal(userErrorMessage('Firebase: Error (auth/invalid-credential).'), message);
  assert.match(userErrorMessage({ code: 'auth/too-many-requests' }), /wait a few minutes/);
  assert.match(userErrorMessage({ code: 'auth/popup-blocked' }), /Allow pop-ups/);
  assert.match(userErrorMessage({ code: 'auth/network-request-failed' }), /internet connection/);
});
test('service errors are safe while explicit validation and conflict recovery survive', () => {
  assert.match(userErrorMessage({ code: 'firestore/permission-denied' }), /do not have permission/);
  assert.match(userErrorMessage({ code: 'functions/unauthenticated' }), /sign in again/);
  assert.match(userErrorMessage({ code: 'storage/object-not-found' }), /file is no longer available/);
  const safe = 'Unable to complete this change. Your entries have been kept.';
  for (const error of [{ code: 'auth/new-sdk-code', message: 'secret diagnostic' }, new SyntaxError('Unexpected token in imported JSON'), new TypeError('Cannot read privateData'), new Error('{"authInfo":{"userId":"secret"}}'), 'Firebase: Internal failure']) assert.equal(userErrorMessage(error, safe), safe);
  assert.equal(userErrorMessage(new Error('Choose a permitted mission.')), 'Choose a permitted mission.');
  assert.equal(userErrorMessage(new Error('This record changed. Reload it before saving; your entries are still visible.')), 'This record changed. Reload it before saving; your entries are still visible.');
});
