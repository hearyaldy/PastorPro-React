import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { reportUserError } from '../lib/userErrors';
import { useToast } from './Toast';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_DIMENSION = 256;
const storageKey = (uid: string) => `pastorpro:avatar:${uid}`;

/** Resizes the image on a canvas and returns a small JPEG data URL, so it stays well within localStorage limits. */
function resizeToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale) || 1, h = Math.round(img.height * scale) || 1;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('Image resizing is unavailable in this browser.')); return; }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image file.')); };
    img.src = url;
  });
}

/** Editable profile photo, saved only on this device (localStorage) until cloud storage is wired up. */
export function AvatarUpload({ size = 64 }: { size?: number }) {
  const { profile } = useAuth();
  const { notify } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!profile) { setLocalPhoto(null); return; }
    try { setLocalPhoto(localStorage.getItem(storageKey(profile.uid))); } catch { setLocalPhoto(null); }
  }, [profile?.uid]);

  if (!profile) return null;

  const handleFile = async (file: File) => {
    if (!file.type.startsWith('image/')) { notify('Choose an image file for your profile photo.', 'error'); return; }
    if (file.size > MAX_BYTES) { notify('Choose an image smaller than 5 MB.', 'error'); return; }
    setBusy(true);
    try {
      const dataUrl = await resizeToDataUrl(file);
      localStorage.setItem(storageKey(profile.uid), dataUrl);
      setLocalPhoto(dataUrl);
      setLoadError(false);
      notify('Profile photo updated on this device.', 'success');
    } catch (err) {
      reportUserError(err, 'Could not save your profile photo on this device.');
    } finally {
      setBusy(false);
    }
  };

  const photo = localPhoto || (!loadError ? profile.photoURL : '');

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {photo ? (
        <img
          src={photo}
          alt={profile.displayName}
          referrerPolicy="no-referrer"
          onError={() => setLoadError(true)}
          className="rounded-full object-cover border border-[var(--border-hairline)]"
          style={{ width: size, height: size }}
        />
      ) : (
        <div
          className="rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center font-display font-semibold"
          style={{ width: size, height: size, fontSize: size * 0.32 }}
        >
          {profile.displayName.slice(0, 2).toUpperCase()}
        </div>
      )}
      {busy && (
        <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center">
          <Loader2 className="w-5 h-5 text-white animate-spin" />
        </div>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        aria-label="Change profile photo"
        title="Change profile photo (saved on this device)"
        className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[var(--accent-primary)] text-white flex items-center justify-center border-2 border-[var(--bg-surface)] disabled:opacity-60"
      >
        <Camera className="w-3 h-3" />
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleFile(file);
        }}
      />
    </div>
  );
}
