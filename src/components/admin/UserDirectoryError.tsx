export function UserDirectoryError({ message }: { message: string }) {
  return <div role="alert" className="p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-800 dark:text-red-200 space-y-2">
    <p className="font-semibold">Unable to load user directory</p>
    <p>{message}</p>
    <p>Sign out and sign back in to refresh your session. If this continues, ask an administrator to verify your account’s role, approval status and mission assignment.</p>
  </div>;
}
