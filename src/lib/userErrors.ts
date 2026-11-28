/** User-facing errors are separate from SDK diagnostics. Never expose raw service payloads. */
export const ERROR_NOTIFICATION_EVENT = 'pastorpro:error-notification';
const fallbackMessage = 'Something went wrong. Please try again. If the problem continues, contact your mission administrator.';
const messages: Record<string, string> = {
  'auth/invalid-credential': 'We could not sign you in. Check your email and password, then try again.',
  'auth/wrong-password': 'We could not sign you in. Check your email and password, then try again.',
  'auth/user-not-found': 'We could not sign you in. Check your email and password, then try again.',
  'auth/invalid-email': 'Enter a valid email address, then try again.',
  'auth/missing-password': 'Enter your password to continue.',
  'auth/user-disabled': 'This account is disabled. Contact your mission administrator for help.',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes before trying again.',
  'auth/network-request-failed': 'Unable to connect. Check your internet connection and try again.',
  'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
  'auth/popup-closed-by-user': 'The sign-in window was closed. Select sign in to try again.',
  'auth/cancelled-popup-request': 'The sign-in attempt was interrupted. Please try again.',
  'auth/account-exists-with-different-credential': 'This email uses another sign-in method. Try the method you used when creating your account.',
  'auth/email-already-in-use': 'This email is already registered. Try signing in instead.',
  'auth/weak-password': 'Choose a stronger password with at least six characters.',
  'auth/requires-recent-login': 'Please sign in again before continuing with this action.',
  'auth/user-token-expired': 'Your session has expired. Please sign in again.',
  'auth/invalid-user-token': 'Your session has expired. Please sign in again.',
  'auth/unauthorized-domain': 'Sign-in is not available from this website address. Contact your mission administrator, or try email and password.',
  'auth/operation-not-allowed': 'This sign-in method is unavailable. Try another method or contact your mission administrator.',
  'auth/invalid-action-code': 'This link is invalid or has already been used. Request a new link and try again.',
  'auth/expired-action-code': 'This link has expired. Request a new link and try again.',
  'permission-denied': 'You do not have permission to complete this action. Contact your mission administrator if you need access.',
  'unauthenticated': 'Your session has expired. Please sign in again.',
  'unavailable': 'The service is temporarily unavailable. Check your connection and try again.',
  'deadline-exceeded': 'The service did not respond in time. Check the latest status before retrying.',
  'resource-exhausted': 'The service is busy. Please wait a moment and try again.',
  'not-found': 'This item is no longer available. Refresh the list and try again.',
  'already-exists': 'This item already exists. Refresh the list before trying again.',
  'aborted': 'This item changed while you were working. Reload it before trying again. Your entries are still available.',
  'storage/unauthorized': 'You do not have permission to access this file. Contact your mission administrator for help.',
  'storage/object-not-found': 'This file is no longer available. Refresh the list or contact your mission administrator.',
  'storage/canceled': 'The file transfer was cancelled. Please try again when you are ready.',
  'storage/retry-limit-exceeded': 'The file transfer could not finish. Check your connection and try again.',
};
export function userErrorMessage(error: unknown, fallback = fallbackMessage): string {
  const raw = typeof error === 'string' ? error : error && typeof error === 'object' && 'message' in error ? String(error.message || '') : '';
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code || '') : raw.match(/\b(?:auth|firestore|functions|storage)\/[a-z-]+\b/)?.[0] || '';
  if (messages[code]) return messages[code];
  const baseCode = code.replace(/^(?:firestore|functions)\//, '');
  if (messages[baseCode]) return messages[baseCode];
  if (code || error instanceof SyntaxError || error instanceof TypeError || error instanceof ReferenceError || /firebase|firestore|\bstack\b|\b(?:Type|Syntax|Reference)Error\b|^\s*[{[]|\b(?:permission-denied|failed-precondition|internal|unknown)\b/i.test(raw)) return fallback;
  // Explicit application validation/conflict messages can retain useful recovery steps.
  return raw.trim() && raw.length <= 1000 ? raw.trim() : fallback;
}
export function reportUserError(error: unknown, fallback?: string): string {
  console.error('Operation failed:', error);
  const message = userErrorMessage(error, fallback);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ERROR_NOTIFICATION_EVENT, { detail: message }));
  return message;
}
