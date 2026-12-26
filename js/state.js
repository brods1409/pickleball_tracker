import { FORMAT_CONFIGS, DEFAULT_FORMAT_BY_COUNT, makeEmptyScores } from "./rotations.js";
import {
  fetchClubPlayers,
  syncPlayersToCloud,
  fetchLatestSession,
  saveSessionToCloud
} from "./supabase-client.js";

export const STORAGE_KEY = "pb_rr_tracker_v5";

export const state = {
  playerCount: 6,
  format: "6_6game",
  target: 11,
  savedPlayers: [],
  players: ["Player 1", "Player 2", "Player 3", "Player 4", "Player 5", "Player 6", "Player 7", "Player 8"],
  scores: makeEmptyScores(),
  audio: { voiceEnabled: true, chimeEnabled: true, selectedVoiceURI: "", rate: 1.0 }
};

let activeCloudSessionId = null;
let cloudSyncTimer = null;

export function teamLabel(teamCode) {
  return teamCode === "A" ? "Team Red" : "Team Orange";
}

export function isGenericPlaceholder(name) {
  return /^Player\s+\d+$/i.test(String(name || "").trim());
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function addNameToSavedRoster(rawName) {
  const clean = String(rawName || "").trim();
  if (!clean || isGenericPlaceholder(clean)) return false;
  const exists = state.savedPlayers.some((n) => n.toLowerCase() === clean.toLowerCase());
  if (!exists) {
    state.savedPlayers.push(clean);
    state.savedPlayers.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    return true;
  }
  return false;
}

export function loadState() {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem("pb_rr_tracker_v4") ||
      localStorage.getItem("pb_6p_tracker_v3");
    if (!raw) return;
    const parsed = JSON.parse(raw);

    if (parsed && Array.isArray(parsed.savedPlayers)) {
      parsed.savedPlayers.forEach((n) => addNameToSavedRoster(n));
    }
    if (parsed && Array.isArray(parsed.players)) {
      for (let i = 0; i < Math.min(8, parsed.players.length); i++) {
        if (parsed.players[i]) {
          state.players[i] = String(parsed.players[i]);
          addNameToSavedRoster(state.players[i]);
        }
      }
    }
    if (parsed && [4, 5, 6, 7, 8].includes(Number(parsed.playerCount))) {
      state.playerCount = Number(parsed.playerCount);
    }
    if (parsed && parsed.format) {
      const legacyMap = { "6game": "6_6game", "8game": "6_8game" };
      const mappedFmt = legacyMap[parsed.format] || parsed.format;
      if (FORMAT_CONFIGS[mappedFmt]) {
        state.format = mappedFmt;
        state.playerCount = FORMAT_CONFIGS[mappedFmt].playerCount;
      }
    }
    if (parsed && [11, 15, 21].includes(Number(parsed.target))) {
      state.target = Number(parsed.target);
    }
    if (parsed && parsed.scores) {
      const legacyMap = { "6game": "6_6game", "8game": "6_8game" };
      Object.keys(parsed.scores).forEach((rawKey) => {
        const targetKey = legacyMap[rawKey] || rawKey;
        if (
          FORMAT_CONFIGS[targetKey] &&
          Array.isArray(parsed.scores[rawKey]) &&
          parsed.scores[rawKey].length === FORMAT_CONFIGS[targetKey].games.length
        ) {
          state.scores[targetKey] = parsed.scores[rawKey].map((s) => ({
            a: Math.max(0, parseInt(s.a, 10) || 0),
            b: Math.max(0, parseInt(s.b, 10) || 0)
          }));
        }
      });
    }
    if (parsed && parsed.audio) {
      state.audio = Object.assign(state.audio, parsed.audio);
    }
  } catch (e) {}
}

export function queueCloudSync() {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(async () => {
    await syncPlayersToCloud(state.savedPlayers);
    activeCloudSessionId = await saveSessionToCloud(state, activeCloudSessionId);
  }, 400);
}

export async function hydrateFromCloud() {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  let changed = false;

  const cloudPlayers = await fetchClubPlayers();
  if (Array.isArray(cloudPlayers) && cloudPlayers.length > 0) {
    cloudPlayers.forEach((n) => {
      if (addNameToSavedRoster(n)) changed = true;
    });
  }

  const latest = await fetchLatestSession();
  if (latest) {
    activeCloudSessionId = latest.id;
    const localRaw = localStorage.getItem(STORAGE_KEY);
    if (!localRaw) {
      if ([4, 5, 6, 7, 8].includes(Number(latest.player_count))) {
        state.playerCount = Number(latest.player_count);
      }
      if (latest.format && FORMAT_CONFIGS[latest.format]) {
        state.format = latest.format;
      }
      if ([11, 15, 21].includes(Number(latest.target))) {
        state.target = Number(latest.target);
      }
      if (Array.isArray(latest.lineup)) {
        state.players = latest.lineup.slice(0, 8);
      }
      if (latest.scores && typeof latest.scores === "object") {
        state.scores = Object.assign(state.scores, latest.scores);
      }
      changed = true;
    }
  }

  if (changed) saveState();
  return changed;
}

export function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {}
  queueCloudSync();
}

export function getActiveConfig() {
  return FORMAT_CONFIGS[state.format] || FORMAT_CONFIGS[DEFAULT_FORMAT_BY_COUNT[state.playerCount]];
}

export function isMatchComplete(scoreA, scoreB, target) {
  return Math.max(scoreA, scoreB) >= target && Math.abs(scoreA - scoreB) >= 2;
}
