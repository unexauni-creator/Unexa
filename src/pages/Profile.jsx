import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import UniImage from "../components/UniImage.jsx";
import { getInitials } from "../lib/initials.js";
import { loadPrefs, savePrefs } from "../lib/notifications.js";
import { STEPS } from "../lib/onboardingSteps.js";
import Icon from "../components/Icon.jsx";

const SETTINGS_SECTIONS = [
  { id: "profile", label: "Edit profile" },
  { id: "notifications", label: "Notifications" },
  { id: "security", label: "Security" },
];

function ToggleSwitch({ checked, onChange }) {
  return (
    <button
      type="button"
      className={`settings-toggle ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
    >
      <span className="settings-toggle-knob" />
    </button>
  );
}

// The onboarding answers, right on the profile page: a summary, and the same questions to change them.
// Home marks programmes that fit them "For you".
const emptyDraft = (data) => Object.fromEntries(STEPS.map(st => [st.column, data?.[st.column] ?? (st.type === "multi" ? [] : "")]));
const chosen = (v) => (Array.isArray(v) ? v : v ? [v] : []);

function ProfileAnswers() {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null); // non-null while the sidebar is open
  const [userId, setUserId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: { user } = {} } = await supabase.auth.getUser().catch(() => ({ data: {} }));
      const { data } = user ? await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle() : { data: null };
      if (!alive) return;
      setUserId(user?.id ?? null);
      setSaved(emptyDraft(data));
    })();
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!draft) return;
    const esc = (e) => { if (e.key === "Escape") setDraft(null); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [draft]);
  function pick(st, option) {
    setStatus(null);
    setDraft(d => {
      if (st.type === "single") return { ...d, [st.column]: d[st.column] === option ? "" : option };
      const cur = d[st.column] ?? [];
      if (cur.includes(option)) return { ...d, [st.column]: cur.filter(x => x !== option) };
      if (st.max && cur.length >= st.max) return d;
      return { ...d, [st.column]: [...cur, option] };
    });
  }
  async function save() {
    if (!userId) { setStatus("error"); return; }
    setSaving(true);
    const { error } = await supabase.from("profiles").upsert({ id: userId, ...draft });
    setSaving(false);
    if (error) { setStatus("error"); return; }
    setSaved(draft); setStatus("saved");
    setTimeout(() => { setDraft(null); setStatus(null); }, 900);
  }
  const count = saved ? STEPS.reduce((n, st) => n + (chosen(saved[st.column]).length ? 1 : 0), 0) : 0;
  return (
    <>
      <button className="profile-answers-btn" onClick={() => { setStatus(null); setDraft(saved ?? emptyDraft(null)); }}>
        <Icon name="edit" size={22} />
        Your answers
        {saved && <span className="profile-answers-count">{count}/{STEPS.length}</span>}
      </button>
      {draft && createPortal(
        <div className="filter-backdrop" onClick={() => setDraft(null)}>
          <div className="filter-panel answers-panel" role="dialog" aria-modal="true" aria-label="Your answers" onClick={e => e.stopPropagation()}>
            <div className="filter-handle-bar" />
            <div className="filter-header">
              <div>
                <span className="filter-title">Your answers</span>
                <div className="answers-lead">Programmes that fit these are marked “For you” on Home.</div>
              </div>
              <button className="filter-close-btn" onClick={() => setDraft(null)} aria-label="Close">✕</button>
            </div>
            <div className="filter-body">
              {STEPS.map(st => {
                const v = draft[st.column];
                const n = chosen(v).length;
                return (
                  <div key={st.key} className="answers-group">
                    <div className="answers-q">
                      <span>{st.title}</span>
                      {n > 0 && st.type === "multi" && <em>{n} chosen</em>}
                    </div>
                    <div className="answers-sub">{st.sub}</div>
                    <div className="answers-chips">
                      {st.options.map(o => {
                        const on = st.type === "multi" ? (v ?? []).includes(o) : v === o;
                        return (
                          <button key={o} type="button" className={`answers-chip ${on ? "is-on" : ""}`} aria-pressed={on} onClick={() => pick(st, o)}>
                            {on && <Icon name="check" size={22} />}
                            {o}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="filter-footer">
              {status === "saved" && <span className="answers-saved">✓ Saved</span>}
              {status === "error" && <span className="answers-error" role="alert">Couldn't save. Try again.</span>}
              <button className="filter-clear-btn" onClick={() => setDraft(null)} disabled={saving}>Cancel</button>
              <button className="filter-save-btn" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save answers"}</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

function SettingsPage({ onClose, avatarUrl, onAvatarChange, coverUrl, onCoverChange, photoError, userName, bio, onSaveProfile, onLogout, userEmail }) {
  const [activeSection, setActiveSection] = useState("profile");
  // edits stay here until Save; Cancel simply leaves them behind
  const [name, setName] = useState(userName || "");
  const [draftBio, setDraftBio] = useState(bio || "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [phone, setPhone] = useState("");
  // notification settings are saved on this device and used by the bell on Home
  const [notifPrefs, setNotifPrefs] = useState(loadPrefs);
  const setPref = (key) => (value) => {
    const next = { ...notifPrefs, [key]: value };
    setNotifPrefs(next);
    savePrefs(next);
  };
  const notifNewUni = notifPrefs.newUni, setNotifNewUni = setPref("newUni");
  const notifDeadlines = notifPrefs.deadlines, setNotifDeadlines = setPref("deadlines");
  const notifTips = notifPrefs.tips, setNotifTips = setPref("tips");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const avatarInputRef = useRef(null);
  const bannerInputRef = useRef(null);

  function handleAvatarSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onAvatarChange(reader.result);
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  function handleBannerSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onCoverChange(reader.result);
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  async function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setSaveError("Please enter your name.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveProfile({ name: trimmed, bio: draftBio.trim() });
      onClose();
    } catch (err) {
      console.error("Couldn't save profile:", err.message);
      setSaveError("We couldn't save your changes. Please try again.");
      setSaving(false);
    }
  }

  async function handleDeleteAccount() {
    setDeleting(true);
    setDeleteError(null);

    const { error } = await supabase.rpc("delete_user");

    if (error) {
      setDeleting(false);
      setDeleteError(error.message);
      return;
    }

    // Account is gone server-side: sign out locally and return to landing.
    await onLogout();
  }

  function closeDeleteModal() {
    if (deleting) return;
    setShowDeleteConfirm(false);
    setDeleteError(null);
  }

  return (
    <div className="settings-page">
      {/* ── Header row: back button + tabs. OUTSIDE the scrollable card, same as UniversityDetail ── */}
      <div className="settings-header-row">
        <button className="settings-back-btn" onClick={onClose} aria-label="Back">
          <Icon name="chevron-left" size={24} className="settings-back-icon" />
        </button>

        <div className="settings-tabs">
          {SETTINGS_SECTIONS.map(s => (
            <button
              key={s.id}
              className={`settings-tab ${activeSection === s.id ? "active" : ""}`}
              onClick={() => setActiveSection(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Card: all settings content lives in here, same scroll container as UniversityDetail ── */}
      <div className="settings-scroll">
        <div className="settings-body">
          {/* Banner + avatar are only shown on the Edit profile tab */}
          {activeSection === "profile" && (
            <>
              <div className={`settings-banner ${!coverUrl ? "settings-banner-empty" : ""}`} onClick={() => bannerInputRef.current?.click()}>
                {coverUrl && <img src={coverUrl} alt="Cover" className="settings-banner-img" />}
                <div className="settings-banner-action">
                  <Icon name="edit" size={22} />
                  {coverUrl ? "Change banner" : "Add banner"}
                </div>
                <input
                  ref={bannerInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={handleBannerSelect}
                />
              </div>

              <div className="settings-avatar-overlap-wrap" onClick={() => avatarInputRef.current?.click()}>
                {avatarUrl ? (
                  <img src={avatarUrl} alt="Avatar" className="settings-avatar-overlap-img" />
                ) : (
                  <div className="settings-avatar-overlap-placeholder">{getInitials(name)}</div>
                )}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={handleAvatarSelect}
                />
              </div>
            </>
          )}

          <div className={`settings-page-content ${activeSection !== "profile" ? "settings-page-content-flush" : ""}`}>
            {activeSection === "profile" && (
              <>
                <div className="settings-field">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">Full name</div>
                  </div>
                  <input className="settings-input" value={name} onChange={e => setName(e.target.value)} />
                </div>

                <div className="settings-field">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">Email</div>
                  </div>
                  <input className="settings-input" type="email" value={userEmail || ""} readOnly />
                </div>

                <div className="settings-field">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">Bio</div>
                    <div className="settings-field-hint">A short line about you and what you're looking for</div>
                  </div>
                  <textarea className="settings-input settings-textarea" value={draftBio} onChange={e => setDraftBio(e.target.value)} rows={4} />
                </div>

                <div className="settings-field">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">Phone number</div>
                    <div className="settings-field-hint">Optional</div>
                  </div>
                  <input className="settings-input" type="tel" value={phone} onChange={e => setPhone(e.target.value)} />
                </div>

                {(saveError || photoError) && <p className="settings-save-error" role="alert">{saveError || photoError}</p>}

                <div className="settings-page-actions">
                  <button className="filter-clear-btn" onClick={onClose} disabled={saving}>Cancel</button>
                  <button className="filter-save-btn" onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save"}</button>
                </div>
              </>
            )}

            {activeSection === "notifications" && (
              <>
                <div className="settings-field settings-field-row">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">New universities</div>
                    <div className="settings-field-hint">Get notified when a new university joins Unexa</div>
                  </div>
                  <ToggleSwitch checked={notifNewUni} onChange={setNotifNewUni} />
                </div>

                <div className="settings-field settings-field-row">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">Application deadlines</div>
                    <div className="settings-field-hint">Reminders before saved programs close applications</div>
                  </div>
                  <ToggleSwitch checked={notifDeadlines} onChange={setNotifDeadlines} />
                </div>

                <div className="settings-field settings-field-row">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">Tips & suggestions</div>
                    <div className="settings-field-hint">Occasional tips to improve your profile and matches</div>
                  </div>
                  <ToggleSwitch checked={notifTips} onChange={setNotifTips} />
                </div>

                <div className="settings-page-actions">
                  <button className="filter-clear-btn" onClick={onClose}>Cancel</button>
                  <button className="filter-save-btn" onClick={onClose}>Save</button>
                </div>
              </>
            )}

            {activeSection === "security" && (
              <>
                <div className="settings-field">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">Current password</div>
                  </div>
                  <input className="settings-input" type="password" placeholder="••••••••" />
                </div>

                <div className="settings-field">
                  <div className="settings-field-label-block">
                    <div className="settings-field-label">New password</div>
                  </div>
                  <input className="settings-input" type="password" placeholder="••••••••" />
                </div>

                <div className="settings-page-actions">
                  <button className="filter-clear-btn" onClick={onClose}>Cancel</button>
                  <button className="filter-save-btn" onClick={onClose}>Save</button>
                </div>

                <div className="settings-account-section">
                  <div className="settings-account-title">Account</div>

                  <div className="settings-account-row">
                    <div className="settings-field-label-block">
                      <div className="settings-field-label">Log out</div>
                      <div className="settings-field-hint">Sign out of Unexa on this device</div>
                    </div>
                    <button className="settings-nav-logout" onClick={onLogout}>
                      <Icon name="log-out" size={22} />
                      Log out
                    </button>
                  </div>

                  <div className="settings-account-row">
                    <div className="settings-field-label-block">
                      <div className="settings-field-label">Delete account</div>
                      <div className="settings-field-hint">Permanently delete your account and all your data. This can't be undone.</div>
                    </div>
                    <button className="settings-delete-btn" onClick={() => setShowDeleteConfirm(true)}>
                      <Icon name="delete" size={22} />
                      Delete account
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {showDeleteConfirm && createPortal(
        <div className="settings-modal-overlay" onClick={closeDeleteModal}>
          <div className="settings-modal" onClick={e => e.stopPropagation()}>
            <div className="settings-modal-title">Delete your account?</div>
            <p className="settings-modal-text">
              This will permanently delete your account and everything linked to it. You won't be able to get it back.
            </p>
            {deleteError && <p className="settings-modal-error">{deleteError}</p>}
            <div className="settings-modal-actions">
              <button className="filter-clear-btn" onClick={closeDeleteModal} disabled={deleting}>Cancel</button>
              <button className="settings-delete-confirm-btn" onClick={handleDeleteAccount} disabled={deleting}>
                {deleting ? "Deleting..." : "Delete account"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default function Profile({
  savedUniversities = [],
  savedLoading = false,
  onToggleSave,
  onSelectUni,
  avatarUrl,
  coverUrl,
  onAvatarChange,
  onCoverChange,
  userName,
  userEmail,
  bio = "",
  onSaveProfile,
  photoError,
  onLogout,
}) {
  const navigate = useNavigate();
  const [showSettings, setShowSettings] = useState(false);
  const name = userName || "";
  const avatarInputRef = useRef(null);
  const coverInputRef = useRef(null);

  function handleFileSelect(e, onChange) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onChange(reader.result);
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  if (showSettings) {
    return (
      <SettingsPage
        onClose={() => setShowSettings(false)}
        avatarUrl={avatarUrl}
        onAvatarChange={onAvatarChange}
        coverUrl={coverUrl}
        onCoverChange={onCoverChange}
        photoError={photoError}
        userName={userName}
        bio={bio}
        onSaveProfile={onSaveProfile}
        onLogout={onLogout}
        userEmail={userEmail}
      />
    );
  }

  return (
    <div className="profile-page">

      <div className={`profile-cover ${!coverUrl ? "profile-cover-empty" : ""}`}>
        {coverUrl && <img src={coverUrl} alt="Cover" className="profile-cover-img" />}

        <div className="profile-cover-actions">
          <button className="profile-photo-action-btn" onClick={() => coverInputRef.current?.click()}>
            <Icon name="edit" size={23} />
            {coverUrl ? "Change cover" : "Add cover photo"}
          </button>
          {coverUrl && (
            <button className="profile-photo-action-btn profile-photo-action-remove" onClick={() => onCoverChange(null)}>
              <Icon name="delete" size={23} />
              Remove
            </button>
          )}
        </div>

        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={e => handleFileSelect(e, onCoverChange)}
        />
      </div>

      <div className="profile-info-row">
        <div className="profile-left">
          <div className="profile-avatar-wrap">
            {avatarUrl ? (
              <img src={avatarUrl} alt="Avatar" className="profile-avatar" />
            ) : (
              <div className="profile-avatar profile-avatar-placeholder">{getInitials(name)}</div>
            )}

            <div className="profile-avatar-actions">
              <button
                className="profile-avatar-action-btn"
                onClick={() => avatarInputRef.current?.click()}
                aria-label="Change photo"
              >
                <Icon name="edit" size={20} />
              </button>
              {avatarUrl && (
                <button
                  className="profile-avatar-action-btn profile-avatar-action-remove"
                  onClick={() => onAvatarChange(null)}
                  aria-label="Remove photo"
                >
                  <Icon name="delete" size={20} />
                </button>
              )}
            </div>

            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={e => handleFileSelect(e, onAvatarChange)}
            />
          </div>
          <div className="profile-info">
            <div className="profile-name">{name}</div>
            {bio && <div className="profile-bio">{bio}</div>}
            {photoError && <p className="settings-save-error" role="alert">{photoError}</p>}
          </div>
        </div>
        <div className="profile-btns">
        <ProfileAnswers />
        <button className="profile-settings-btn" onClick={() => setShowSettings(true)}>
          Settings
          <Icon name="settings" size={23} className="profile-settings-icon" />
        </button>
        </div>
      </div>

      <div className="profile-content">
        <div className="profile-section-header">
          <h2 className="profile-section-title">Saved universities</h2>
          {savedUniversities.length > 0 && (
            <span className="profile-section-count">{savedUniversities.length}</span>
          )}
        </div>

        {savedLoading ? (
          <div className="profile-empty">
            <div className="profile-empty-desc">Loading saved universities...</div>
          </div>
        ) : savedUniversities.length > 0 ? (
          <div className="uni-grid">
            {savedUniversities.map(uni => (
              <div key={uni.id} className="uni-card-new" onClick={() => onSelectUni?.(uni)}>
                <UniImage src={uni.image} name={uni.name} className="uni-card-img" />
                <div className="uni-card-glass">
                  {uni.image && <img src={uni.image} alt="" aria-hidden="true" className="card-glass-photo" />}
                  <div className="uni-card-glass-blur" />
                  <div className="uni-card-text">
                    <div className="uni-card-title">{uni.program || uni.name}</div>
                    <div className="uni-card-subtitle">{uni.program ? uni.name : uni.desc}</div>
                  </div>
                  <button
                    className="uni-card-save saved"
                    onClick={e => { e.stopPropagation(); onToggleSave?.(uni); }}
                    aria-label="Remove from saved"
                  >
                    <Icon name="save-fill" size={23} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="profile-empty">
            <Icon name="save" size={22} className="profile-empty-icon" />
            <div className="profile-empty-title">No saved universities yet</div>
            <div className="profile-empty-desc">Tap the bookmark icon on any university card on Home to save it here.</div>
            <button className="detail-btn-primary" style={{ marginTop: 16 }} onClick={() => navigate("/app")}>Browse universities</button>
          </div>
        )}
      </div>
    </div>
  );
}