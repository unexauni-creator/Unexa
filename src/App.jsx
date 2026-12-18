import { lazy, Suspense, useState, useEffect } from "react";
import { Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import Sidebar from "./components/Sidebar";
import { supabase } from "./lib/supabaseClient";
import { mapSpecialty } from "./lib/mapSpecialty.js";
import { getInitials } from "./lib/initials.js";
import { loadProfile, removeProfilePhoto, saveProfilePhoto, saveProfileText } from "./lib/profileStore.js";
import "./styles/base.css";
import "./styles/community.css";
import "./styles/landing.css";
import "./styles/profile.css";
import "./styles/university-detail.css";
import "./styles/student-life.css";
import "./styles/dorm.css";
import "./styles/glass.css"; // shared glass tabs and containers, loaded last

// Each page loads only when it is opened, so the first visit downloads much less code.
const Landing = lazy(() => import("./pages/Landing"));
const Login = lazy(() => import("./pages/Login"));
const Signup = lazy(() => import("./pages/Signup"));
const Home = lazy(() => import("./pages/Home"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const CareerRoadmap = lazy(() => import("./pages/CareerRoadmap"));
const Community = lazy(() => import("./pages/Community"));
const UniversityDetail = lazy(() => import("./pages/UniversityDetail"));
const Profile = lazy(() => import("./pages/Profile"));
const Assistant = lazy(() => import("./components/Assistant.jsx"));
const Feedback = lazy(() => import("./pages/Feedback"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const PreviewHome = lazy(() => import("./pages/PreviewHome"));
const PreviewDashboard = lazy(() => import("./pages/PreviewScreens").then((m) => ({ default: m.PreviewDashboard })));
const PreviewRoadmap = lazy(() => import("./pages/PreviewScreens").then((m) => ({ default: m.PreviewRoadmap })));
const PreviewDetail = lazy(() => import("./pages/PreviewScreens").then((m) => ({ default: m.PreviewDetail })));
const DevHome = lazy(() => import("./pages/PreviewScreens").then((m) => ({ default: m.DevHomeFlow })));
const DevRoadmap = lazy(() => import("./pages/PreviewScreens").then((m) => ({ default: m.DevRoadmap })));
const DevDetail = lazy(() => import("./pages/PreviewScreens").then((m) => ({ default: m.DevDetail })));
const PreviewDorm = lazy(() => import("./pages/PreviewScreens").then((m) => ({ default: m.PreviewDorm })));

// Saved universities used to live only in this browser; this key is now read once
// to import them into the account, then removed.
const LEGACY_SAVED_KEY = "unexa_saved_universities";
const COMPARED_UNIS_KEY = "unexa_compared_universities";
// Universities removed from the comparison stay here so they can be added back or deleted for good.
const COMPARE_HISTORY_KEY = "unexa_compare_history";
const MAX_HISTORY = 10;
const JOINED_GROUPS_KEY = "unexa_joined_groups";
const AVATAR_KEY = "unexa_profile_avatar";
const COVER_KEY = "unexa_profile_cover";

function readUserImage(key, userId) {
  if (!userId) return null;
  try {
    return localStorage.getItem(`${key}_${userId}`) || null;
  } catch {
    return null;
  }
}

function clearUserImage(key, userId) {
  try {
    localStorage.removeItem(`${key}_${userId}`);
  } catch {}
}
const AUTH_KEY = "unexa_auth_user";
const MAX_COMPARE = 4;

export default function App() {
  const [selectedUni, setSelectedUni] = useState(null);
  // a school page starts at its top (on phones the whole .main scrolls, and Home left it scrolled down)
  useEffect(() => { if (selectedUni) document.querySelector(".main")?.scrollTo(0, 0); }, [selectedUni]);
  const location = useLocation();
  const navigate = useNavigate();

  const [authUser, setAuthUser] = useState(() => {
    try {
      const stored = localStorage.getItem(AUTH_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  // team members (table public.admins) also see the Feedback page
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    if (!authUser?.id) { setIsAdmin(false); return; }
    supabase.from("admins").select("user_id").eq("user_id", authUser.id).maybeSingle()
      .then(({ data }) => setIsAdmin(Boolean(data)), () => setIsAdmin(false));
  }, [authUser?.id]);

  // The app remembers who is logged in (authUser) for a fast first paint, but the real login is
  // the Supabase session. Keep the two in step: when the session is gone (expired, logged out in
  // another tab, account deleted), forget the user, so the app doesn't look logged in while
  // saving, profile and community quietly fail. Logging in as someone else in another tab switches here too.
  useEffect(() => {
    const forget = () => {
      setAuthUser(null);
      try { localStorage.removeItem(AUTH_KEY); } catch {}
    };
    const fromSession = (u) => ({ id: u.id, email: u.email, name: u.user_metadata?.full_name || u.email.split("@")[0] });
    let active = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active || error) return; // a network error is not a logout
      let stored = null;
      try { stored = JSON.parse(localStorage.getItem(AUTH_KEY)); } catch {}
      if (stored && stored.id !== "preview-user" && !data.session) forget();
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") return forget();
      if (!session?.user) return;
      setAuthUser((prev) => {
        if (!prev || prev.id === session.user.id) return prev;
        const next = fromSession(session.user);
        try { localStorage.setItem(AUTH_KEY, JSON.stringify(next)); } catch {}
        return next;
      });
    });

    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  const [savedUniversities, setSavedUniversities] = useState([]);
  const [savedLoading, setSavedLoading] = useState(() => Boolean(authUser?.id));

  const [comparedUniversities, setComparedUniversities] = useState(() => {
    try {
      const stored = localStorage.getItem(COMPARED_UNIS_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  const [compareHistory, setCompareHistory] = useState(() => {
    try {
      const stored = localStorage.getItem(COMPARE_HISTORY_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  const [joinedGroupIds, setJoinedGroupIds] = useState(() => {
    try {
      const stored = localStorage.getItem(JOINED_GROUPS_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  // Name, bio and photos live in the account, so they follow the user to any device.
  const [avatarUrl, setAvatarUrl] = useState(null);
  const [coverUrl, setCoverUrl] = useState(null);
  const [bio, setBio] = useState("");
  const [photoError, setPhotoError] = useState(null);

  async function changePhoto(kind, dataUrl) {
    const [current, setCurrent] = kind === "avatar" ? [avatarUrl, setAvatarUrl] : [coverUrl, setCoverUrl];
    setPhotoError(null);
    setCurrent(dataUrl); // show it right away, then replace it with the stored copy
    try {
      if (dataUrl) setCurrent(await saveProfilePhoto(authUser.id, kind, dataUrl, current));
      else await removeProfilePhoto(authUser.id, kind, current);
    } catch (err) {
      console.error("Couldn't save photo:", err.message);
      setCurrent(current);
      setPhotoError("We couldn't save your photo. Please try again.");
    }
  }

  async function saveProfile({ name, bio: nextBio }) {
    await saveProfileText(authUser.id, { name, bio: nextBio });
    setBio(nextBio);
    handleLogin({ ...authUser, name });
  }

  // Load the signed-in account's profile. Photos saved earlier only in this browser move into the account.
  useEffect(() => {
    const userId = authUser?.id;
    setAvatarUrl(null);
    setCoverUrl(null);
    setBio("");
    setPhotoError(null);
    if (!userId) return undefined;
    let cancelled = false;

    async function load() {
      let profile;
      try {
        profile = await loadProfile(userId);
      } catch (err) {
        console.error("Couldn't load profile:", err.message);
        return;
      }
      if (cancelled) return;
      setBio(profile?.bio ?? "");
      setAvatarUrl(profile?.avatar_url ?? null);
      setCoverUrl(profile?.cover_url ?? null);

      for (const [kind, key, stored, setCurrent] of [
        ["avatar", AVATAR_KEY, profile?.avatar_url, setAvatarUrl],
        ["cover", COVER_KEY, profile?.cover_url, setCoverUrl],
      ]) {
        const local = readUserImage(key, userId);
        if (!local) continue;
        if (stored) { clearUserImage(key, userId); continue; }
        try {
          const url = await saveProfilePhoto(userId, kind, local, null);
          clearUserImage(key, userId);
          if (!cancelled) setCurrent(url);
        } catch (err) {
          console.error("Couldn't move photo to account:", err.message);
          if (!cancelled) setCurrent(local);
        }
      }
    }
    load();
    return () => { cancelled = true; };
  }, [authUser?.id]);

  // Saved universities live in the account (table: saved_universities).
  // Load them whenever the signed-in user changes; clear them on logout.
  useEffect(() => {
    if (!authUser?.id) {
      setSavedUniversities([]);
      setSavedLoading(false);
      return;
    }

    let cancelled = false;

    async function loadSaved() {
      setSavedLoading(true);

      // One-time import of saves made before they were stored in the account.
      try {
        const legacy = JSON.parse(localStorage.getItem(LEGACY_SAVED_KEY) || "[]");
        if (Array.isArray(legacy) && legacy.length > 0) {
          const rows = legacy.map(u => ({ user_id: authUser.id, specialty_id: String(u.id) }));
          const { error: importError } = await supabase
            .from("saved_universities")
            .upsert(rows, { onConflict: "user_id,specialty_id", ignoreDuplicates: true });
          if (!importError) localStorage.removeItem(LEGACY_SAVED_KEY);
        } else {
          localStorage.removeItem(LEGACY_SAVED_KEY);
        }
      } catch {}

      const { data: rows, error } = await supabase
        .from("saved_universities")
        .select("specialty_id")
        .eq("user_id", authUser.id)
        .order("created_at", { ascending: true });

      if (cancelled) return;
      if (error) {
        console.error("Couldn't load saved universities:", error.message);
        setSavedLoading(false);
        return;
      }

      const ids = rows.map(r => r.specialty_id);
      if (ids.length === 0) {
        setSavedUniversities([]);
        setSavedLoading(false);
        return;
      }

      const { data: specs, error: specsError } = await supabase
        .from("specialties")
        .select("*, universities(*)")
        .in("id", ids);

      if (cancelled) return;
      if (specsError) {
        console.error("Couldn't load saved university details:", specsError.message);
        setSavedLoading(false);
        return;
      }

      const byId = new Map(specs.map(spec => [String(spec.id), mapSpecialty(spec)]));
      setSavedUniversities(ids.map(id => byId.get(id)).filter(Boolean));
      setSavedLoading(false);
    }

    loadSaved();
    return () => { cancelled = true; };
  }, [authUser?.id]);

  useEffect(() => {
    try {
      localStorage.setItem(COMPARED_UNIS_KEY, JSON.stringify(comparedUniversities));
    } catch {}
  }, [comparedUniversities]);

  useEffect(() => {
    try {
      localStorage.setItem(COMPARE_HISTORY_KEY, JSON.stringify(compareHistory));
    } catch {}
  }, [compareHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(JOINED_GROUPS_KEY, JSON.stringify(joinedGroupIds));
    } catch {}
  }, [joinedGroupIds]);

  useEffect(() => {
    setSelectedUni(null);
  }, [location.pathname]);

  async function toggleSaveUni(uni) {
    if (!authUser?.id) return;

    const wasSaved = savedUniversities.some(u => u.id === uni.id);
    const specialtyId = String(uni.id);

    // Update the UI right away, then sync with the account.
    setSavedUniversities(prev =>
      wasSaved ? prev.filter(u => u.id !== uni.id) : [...prev, uni]
    );

    const { error } = wasSaved
      ? await supabase
          .from("saved_universities")
          .delete()
          .eq("user_id", authUser.id)
          .eq("specialty_id", specialtyId)
      : await supabase
          .from("saved_universities")
          .upsert(
            { user_id: authUser.id, specialty_id: specialtyId },
            { onConflict: "user_id,specialty_id", ignoreDuplicates: true }
          );

    if (error) {
      console.error("Couldn't update saved universities:", error.message);
      // Roll the UI back so it matches what's actually stored.
      setSavedUniversities(prev =>
        wasSaved
          ? (prev.some(u => u.id === uni.id) ? prev : [...prev, uni])
          : prev.filter(u => u.id !== uni.id)
      );
    }
  }

  function addToCompare(uni) {
    if (comparedUniversities.some(u => u.id === uni.id)) return "exists";
    if (comparedUniversities.length >= MAX_COMPARE) return "full";

    setComparedUniversities(prev => (prev.some(u => u.id === uni.id) ? prev : [...prev, uni]));
    // a university that is back in the comparison no longer belongs in the history
    setCompareHistory(prev => prev.filter(u => u.id !== uni.id));
    return "added";
  }

  // Removing from the comparison keeps the university in the history (newest first).
  function removeFromCompare(id) {
    const removed = comparedUniversities.find(u => u.id === id);
    setComparedUniversities(prev => prev.filter(u => u.id !== id));
    if (removed) {
      setCompareHistory(prev => [removed, ...prev.filter(u => u.id !== id)].slice(0, MAX_HISTORY));
    }
  }

  // Deleting from the history removes the university from the comparison page entirely.
  function deleteFromHistory(id) {
    setCompareHistory(prev => prev.filter(u => u.id !== id));
  }


  function handleLogin(user) {
    setAuthUser(user);
    try {
      localStorage.setItem(AUTH_KEY, JSON.stringify(user));
    } catch {}
  }

  async function handleLogout() {
    setAuthUser(null);
    try {
      localStorage.removeItem(AUTH_KEY);
    } catch {}
    await supabase.auth.signOut();
    navigate("/");
  }

  const userInitials = getInitials(authUser?.name);

  return (
    <Suspense fallback={<div className="page-loading" aria-label="Loading" />}>
    <Routes>
      {/* a still picture of the home page, shown inside the landing's browser window */}
      <Route path="/preview/home" element={<PreviewHome />} />
      <Route path="/preview/dashboard" element={<PreviewDashboard />} />
      <Route path="/preview/roadmap" element={<PreviewRoadmap />} />
      <Route path="/preview/detail" element={<PreviewDetail />} />
      <Route path="/preview/dorm" element={<PreviewDorm />} />
      {import.meta.env.DEV && (
        <><Route path="/dev/roadmap" element={<DevRoadmap />} />
        <Route path="/dev/detail" element={<DevDetail />} />
        <Route path="/dev/profile" element={<div className="app"><main className="main"><Profile userName="Lina" userEmail="lina@example.test" /></main></div>} /></>
      )}
      {import.meta.env.DEV && (
        <Route path="/dev/home" element={<DevHome />} />
      )}
      <Route path="/preview/onboarding" element={<Onboarding demo onLogin={() => {}} />} />
      {/* ── Public: always reachable, regardless of login state ── */}
      <Route path="/" element={<Landing />} />
           <Route path="/login" element={<Login onLogin={handleLogin} />} />
      <Route path="/signup" element={<Signup onLogin={handleLogin} />} />
      <Route path="/onboarding" element={<Onboarding onLogin={handleLogin} />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* ── Authenticated app, lives under /app/* ── */}
      <Route
        path="/app/*"
        element={
          authUser ? (
            <div className="app">
              <Sidebar avatarUrl={avatarUrl} userInitials={userInitials} userName={authUser.name} isAdmin={isAdmin} />
              {/* the mascot in the corner: the Unexa assistant */}
              <Suspense fallback={null}><Assistant onOpenProgramme={setSelectedUni} /></Suspense>
              <main className="main">
                {/* a school opens over Home without unmounting it, so the list, tab, filters and scroll stay as they were */}
                {selectedUni && (
                  <UniversityDetail
                    uni={selectedUni}
                    onBack={() => setSelectedUni(null)}
                    savedUniversities={savedUniversities}
                    onToggleSave={toggleSaveUni}
                    comparedUniversities={comparedUniversities}
                    onAddToCompare={addToCompare}
                  />
                )}
                <div className="main-view" style={selectedUni ? { display: "none" } : undefined}>
                  <Routes>
                    <Route
                      index
                      element={
                        <Home
                          active={!selectedUni}
                          onSelectUni={setSelectedUni}
                          savedUniversities={savedUniversities}
                          onToggleSave={toggleSaveUni}
                          currentUser={authUser}
                        />
                      }
                    />
                    <Route
                      path="dashboard"
                      element={
                        <Dashboard
                          comparedUniversities={comparedUniversities}
                          onRemove={removeFromCompare}
                          historyUniversities={compareHistory}
                          onRestore={addToCompare}
                          onDeleteHistory={deleteFromHistory}
                          maxCompare={MAX_COMPARE}
                          onAdd={addToCompare}
                          onAddToCompare={addToCompare}
                          savedUniversities={savedUniversities}
                          onToggleSave={toggleSaveUni}
                        />
                      }
                    />
                    <Route path="career-roadmap" element={<CareerRoadmap savedUniversities={savedUniversities} currentUser={authUser} onSelectUni={setSelectedUni} onToggleSave={toggleSaveUni} />} />
                    <Route
                      path="community"
                      element={
                        <Community
                          currentUser={authUser}
                          avatarUrl={avatarUrl}
                          legacyJoinedIds={joinedGroupIds}
                          onLegacyMigrated={() => setJoinedGroupIds([])}
                        />
                      }
                    />
                    {isAdmin && <Route path="feedback" element={<Feedback />} />}
                    <Route
                      path="profile"
                      element={
                        <Profile
                          savedUniversities={savedUniversities}
                          savedLoading={savedLoading}
                          onToggleSave={toggleSaveUni}
                          onSelectUni={setSelectedUni}
                          avatarUrl={avatarUrl}
                          coverUrl={coverUrl}
                          onAvatarChange={(url) => changePhoto("avatar", url)}
                          onCoverChange={(url) => changePhoto("cover", url)}
                          photoError={photoError}
                          bio={bio}
                          onSaveProfile={saveProfile}
                          userName={authUser.name}
                          userEmail={authUser.email}
                          onLogout={handleLogout}
                        />
                      }
                    />
                    <Route
                      path="*"
                      element={
                        <Home
                          active={!selectedUni}
                          onSelectUni={setSelectedUni}
                          savedUniversities={savedUniversities}
                          onToggleSave={toggleSaveUni}
                          currentUser={authUser}
                        />
                      }
                    />
                  </Routes>
                </div>
              </main>
            </div>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />

      {/* Anything else falls back to Landing */}
      <Route path="*" element={<Landing />} />
    </Routes>
    </Suspense>
  );
}