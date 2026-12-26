import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm";

export const SUPABASE_URL = "https://vxqnglxpnwpklyxqiwrh.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_9aHj2pWH3b1CY64XqlKdPw_V2cAnOGg";
export const CLUB_ID = "97b9fb81-1939-4d2d-8bd5-8d5c7ee443e2";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

// ---- Auth Helpers ----
export async function getCurrentUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data?.user || null;
}

export async function sendMagicLink(email) {
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabase.auth.signInWithOtp({
    email: String(email || "").trim(),
    options: { emailRedirectTo: redirectTo }
  });
  return { ok: !error, error: error ? error.message : null };
}

export async function signOutCloud() {
  const { error } = await supabase.auth.signOut();
  return { ok: !error, error: error ? error.message : null };
}

export function onAuthChange(callback) {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session?.user || null);
  });
  return data?.subscription || null;
}

// ---- Database Sync Helpers ----
export async function fetchClubPlayers() {
  if (!CLUB_ID) return null;
  const { data, error } = await supabase
    .from("players")
    .select("name")
    .eq("club_id", CLUB_ID)
    .order("name", { ascending: true });

  if (error) {
    console.warn("Supabase fetchClubPlayers failed:", error.message);
    return null;
  }
  return (data || []).map((row) => row.name);
}

export async function syncPlayersToCloud(names) {
  if (!CLUB_ID) return false;
  const cleaned = [...new Set((names || []).map((n) => String(n || "").trim()).filter(Boolean))];
  if (cleaned.length === 0) return true;

  const rows = cleaned.map((name) => ({ club_id: CLUB_ID, name }));
  const { error } = await supabase
    .from("players")
    .upsert(rows, { onConflict: "club_id,name", ignoreDuplicates: true });

  if (error) {
    console.warn("Supabase syncPlayersToCloud failed:", error.message);
    return false;
  }
  return true;
}

export async function fetchLatestSession() {
  if (!CLUB_ID) return null;
  const { data, error } = await supabase
    .from("sessions")
    .select("id, player_count, format, target, lineup, scores, updated_at")
    .eq("club_id", CLUB_ID)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.warn("Supabase fetchLatestSession failed:", error.message);
    return null;
  }
  return data;
}

export async function saveSessionToCloud(sessionPayload, existingSessionId = null) {
  if (!CLUB_ID) return null;
  const record = {
    club_id: CLUB_ID,
    player_count: sessionPayload.playerCount,
    format: sessionPayload.format,
    target: sessionPayload.target,
    lineup: sessionPayload.players,
    scores: sessionPayload.scores,
    updated_at: new Date().toISOString()
  };

  if (existingSessionId) {
    const { data, error } = await supabase
      .from("sessions")
      .update(record)
      .eq("id", existingSessionId)
      .select("id")
      .single();
    if (error) {
      console.warn("Supabase session update failed:", error.message);
      return existingSessionId;
    }
    return data?.id || existingSessionId;
  }

  const { data, error } = await supabase
    .from("sessions")
    .insert(record)
    .select("id")
    .single();
  if (error) {
    console.warn("Supabase session insert failed:", error.message);
    return null;
  }
  return data?.id || null;
}
