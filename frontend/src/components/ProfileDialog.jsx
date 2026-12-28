import { useEffect, useState } from 'react';
import { updateProfile } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import './ProfileDialog.css';

const MAX_AVATAR_DATA_URL_LENGTH = 850000;

async function compressProfilePicture(file) {
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = imageUrl;
    await image.decode();

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare this image.');

    let scale = Math.min(1, 512 / Math.max(image.width, image.height));
    for (let attempt = 0; attempt < 8; attempt += 1) {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.82, 0.68, 0.54, 0.4]) {
        const dataUrl = canvas.toDataURL('image/webp', quality);
        if (dataUrl.startsWith('data:image/webp;') && dataUrl.length <= MAX_AVATAR_DATA_URL_LENGTH) {
          return dataUrl;
        }
        const jpegDataUrl = canvas.toDataURL('image/jpeg', quality);
        if (jpegDataUrl.length <= MAX_AVATAR_DATA_URL_LENGTH) return jpegDataUrl;
      }
      scale *= 0.75;
    }

    throw new Error('This image could not be compressed enough. Choose a smaller image.');
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

function accountProvider(user) {
  const providers = [...new Set((user?.providerData || []).map(({ providerId }) => ({
    password: 'Email',
    'google.com': 'Google',
    'apple.com': 'Apple',
    'facebook.com': 'Facebook',
    'phone': 'Phone'
  }[providerId] || providerId)))];
  return providers.join(', ') || 'Account';
}

function memberSince(user) {
  const createdAt = user?.metadata?.creationTime;
  if (!createdAt) return '—';
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

export default function ProfileDialog({ user, profilePhotoURL: savedPhotoURL, mode, onClose, onSaved, onSwitchWorkspace }) {
  const [editing, setEditing] = useState(mode === 'edit');
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [profilePhotoURL, setProfilePhotoURL] = useState(savedPhotoURL || user?.photoURL || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setProfilePhotoURL(savedPhotoURL || user?.photoURL || '');
  }, [savedPhotoURL, user?.photoURL]);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview('');
      return undefined;
    }
    const previewUrl = URL.createObjectURL(photoFile);
    setPhotoPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [photoFile]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !saving) onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving]);

  async function saveProfile(event) {
    event.preventDefault();
    const name = displayName.trim();
    if (name.length < 2 || name.length > 120) {
      setError('Name must contain 2 to 120 characters.');
      return;
    }
    if (!user) {
      setError('Your signed-in account could not be found. Sign in again and retry.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      let photoURL = profilePhotoURL;
      if (photoFile) {
        if (!db) throw new Error('Firestore is not configured for this project.');
        photoURL = await compressProfilePicture(photoFile);
        await setDoc(doc(db, 'userProfiles', user.uid), { photoDataUrl: photoURL });
      }
      await updateProfile(user, { displayName: name });
      onSaved({ displayName: name, photoURL });
    } catch (cause) {
      setError(cause.message || 'Could not update your profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="profile-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <section
        className={`profile-dialog${editing ? '' : ' profile-dialog-view'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-dialog-title"
      >
        {editing && (
          <div className="profile-dialog-heading">
            <div>
              <p className="eyebrow">Account</p>
              <h2 id="profile-dialog-title">Edit profile</h2>
            </div>
            <button type="button" className="profile-dialog-close" aria-label="Close profile" onClick={onClose} disabled={saving}>
              <i className="fa-solid fa-xmark" aria-hidden="true" />
            </button>
          </div>
        )}

        {error && <p className="profile-dialog-error" role="alert">{error}</p>}

        {editing ? (
          <form className="profile-dialog-form" onSubmit={saveProfile}>
            <div className="profile-picture-field">
              {photoPreview || profilePhotoURL
                ? <img className="profile-dialog-avatar" src={photoPreview || profilePhotoURL} alt="Profile preview" />
                : <div className="profile-dialog-avatar" aria-hidden="true">{(displayName || user?.email || 'U').slice(0, 2).toUpperCase()}</div>}
              <label className="profile-picture-picker">
                <span>Profile picture</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0] || null;
                    if (!file) return;
                    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                      setError('Choose a JPG, PNG, or WebP image.');
                      event.target.value = '';
                      return;
                    }
                    if (file.size >= 5 * 1024 * 1024) {
                      setError('Choose an image smaller than 5 MB.');
                      event.target.value = '';
                      return;
                    }
                    setError('');
                    setPhotoFile(file);
                  }}
                />
                <small>JPG, PNG, or WebP · smaller than 5 MB</small>
              </label>
            </div>
            <label>
              <span>Full name</span>
              <input
                autoFocus
                required
                minLength="2"
                maxLength="120"
                autoComplete="name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </label>
            <label>
              <span>Email address</span>
              <input type="email" value={user?.email || ''} readOnly />
              <small>Email address cannot be changed here.</small>
            </label>
            <div className="profile-dialog-actions">
              <button type="button" className="profile-dialog-secondary" onClick={onClose} disabled={saving}>Cancel</button>
              <button type="submit" className="profile-dialog-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        ) : (
          <div className="profile-card">
            <div className="profile-card-cover">
              <span className="profile-card-kicker">ACCOUNT PROFILE</span>
              <button type="button" className="profile-card-close" aria-label="Close profile" onClick={onClose}>
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
            <div className="profile-card-body">
              <div className="profile-card-person">
                {profilePhotoURL
                  ? <img className="profile-card-avatar" src={profilePhotoURL} alt="" />
                  : <div className="profile-card-avatar profile-card-avatar-fallback" aria-hidden="true">{(user?.displayName || user?.email || 'U').slice(0, 2).toUpperCase()}</div>}
                <div className="profile-card-name">
                  <h2 id="profile-dialog-title">{user?.displayName || 'Your profile'}</h2>
                  <p>{user?.email || 'Email not available'}</p>
                </div>
              </div>
              <div className="profile-card-stats">
                <div><strong>{memberSince(user)}</strong><span>Member since</span></div>
                <div><strong>{user?.emailVerified ? 'Verified' : 'Not verified'}</strong><span>Email status</span></div>
                <div><strong>{accountProvider(user)}</strong><span>Sign-in method</span></div>
              </div>
            </div>
            <div className="profile-card-actions">
              {onSwitchWorkspace && (
                <button type="button" className="profile-dialog-secondary" onClick={onSwitchWorkspace}>Switch workspace</button>
              )}
              <button type="button" className="profile-dialog-primary" onClick={() => setEditing(true)}>Edit profile</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
