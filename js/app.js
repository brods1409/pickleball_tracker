import { FORMAT_CONFIGS, DEFAULT_FORMAT_BY_COUNT } from "./rotations.js";
import {
 state,
 loadState,
 saveState,
 hydrateFromCloud,
 queueCloudSync,
 getActiveConfig,
 isMatchComplete,
 isGenericPlaceholder,
 addNameToSavedRoster,
 escapeHtml
} from "./state.js";
import {
 getCurrentUser,
 sendMagicLink,
 signOutCloud,
 onAuthChange
} from "./supabase-client.js";
import {
 ensureAudioContext,
 playChime,
 scanVoices,
 speakCallout,
 configureTtsCallbacks
} from "./audio.js";
import {
 isMicEnabled,
 setMicEnabled,
 abortRecognitionForTts,
 scheduleMicRestart,
 configureVoiceHandlers
} from "./voice.js";
import {
 getLiveMatch,
 openLiveMatch,
 handleRallyWin,
 undoLastRally,
 renderLiveMatch,
 bindLiveMatchEvents,
 setOnCloseDashboard
} from "./live-match.js";

let clubDrawerOpen = false;
let inlineAddSlotIdx = null;
let sessionSynced = false;

function setAuthMessage(text, isError = false) {
 const msgEl = document.getElementById("authMessage");
 if (!msgEl) return;
 if (!text) {
  msgEl.classList.add("hidden");
  msgEl.textContent = "";
  return;
 }
 msgEl.textContent = text;
 msgEl.style.color = isError ? "var(--danger)" : "var(--primary-dark)";
 msgEl.classList.remove("hidden");
}

function setStandingsSyncMessage(text, isError = false) {
 const msgEl = document.getElementById("standingsSyncMessage");
 if (!msgEl) return;
 if (!text) {
  msgEl.classList.add("hidden");
  msgEl.textContent = "";
  return;
 }
 msgEl.textContent = text;
 msgEl.style.color = isError ? "var(--danger)" : "var(--primary-dark)";
 msgEl.classList.remove("hidden");
}

function updateResetButtonState() {
 const resetBtn = document.getElementById("resetScoresBtn");
 if (resetBtn) resetBtn.disabled = !sessionSynced;
}

function markScoresDirty() {
 sessionSynced = false;
 updateResetButtonState();
}

function updateAuthUI(user) {
 const pill = document.getElementById("authStatusPill");
 const signedOut = document.getElementById("authSignedOutControls");
 const signedIn = document.getElementById("authSignedInControls");
 if (!pill || !signedOut || !signedIn) return;

 if (user && user.email) {
  pill.textContent = `Signed in: ${user.email}`;
  pill.className = "status-pill";
  signedOut.classList.add("hidden");
  signedIn.classList.remove("hidden");
 } else {
  pill.textContent = "Offline / Read-Only";
  pill.className = "status-pill warn";
  signedOut.classList.remove("hidden");
  signedIn.classList.add("hidden");
 }
}

function renderClubDrawer() {
 const count = state.savedPlayers.length;
 document.getElementById("savedCountLabel").textContent =
  count === 1 ? "1 saved player" : `${count} saved players`;
 const drawer = document.getElementById("clubRosterDrawer");
 drawer.classList.toggle("hidden", !clubDrawerOpen);
 document.getElementById("toggleClubDrawerBtn").textContent =
  clubDrawerOpen ? "Hide Club Roster" : "Manage Club Roster";

 const chipsContainer = document.getElementById("clubChipsContainer");
 if (count === 0) {
  chipsContainer.innerHTML =
   '<span style="font-size:0.82rem;color:var(--muted);">No saved players yet. Type a name above or pick "+ Add / Type New Name..." in any dropdown below.</span>';
  return;
 }

 const activeLower = new Set(state.players.slice(0, state.playerCount).map((n) => n.toLowerCase()));
 chipsContainer.innerHTML = state.savedPlayers
  .map((name, idx) => {
   const inLineup = activeLower.has(name.toLowerCase());
   return `<span class="club-chip ${inLineup ? "in-session" : ""}"><span>${escapeHtml(name)}</span><button type="button" data-remove-saved="${idx}" title="Remove ${escapeHtml(name)}" aria-label="Remove ${escapeHtml(name)}">&times;</button></span>`;
  })
  .join("");
}

function renderRosterSlots() {
 document.getElementById("rosterHeading").textContent = `Today's Lineup (1–${state.playerCount})`;
 const rosterGrid = document.getElementById("rosterGrid");
 rosterGrid.innerHTML = "";
 const activeNames = state.players.slice(0, state.playerCount);
 const counts = {};
 activeNames.forEach((n) => {
  const k = n.trim().toLowerCase();
  counts[k] = (counts[k] || 0) + 1;
 });

 const dupList = Object.keys(counts)
  .filter((k) => counts[k] > 1)
  .map((k) => activeNames.find((n) => n.trim().toLowerCase() === k))
  .filter(Boolean);
 const dupBanner = document.getElementById("duplicateWarning");
 if (dupList.length > 0) {
  dupBanner.textContent = `Heads up: ${dupList.join(", ")} is selected in more than one slot today.`;
  dupBanner.classList.remove("hidden");
 } else {
  dupBanner.classList.add("hidden");
 }

 for (let idx = 0; idx < state.playerCount; idx++) {
  const currentName = state.players[idx] || `Player ${idx + 1}`;
  const isDup = counts[currentName.trim().toLowerCase()] > 1;
  const isInlineAdding = inlineAddSlotIdx === idx;
  const placeholderLabel = `Player ${idx + 1}`;
  const optionsHtml = [
   `<option value="${escapeHtml(placeholderLabel)}" ${currentName === placeholderLabel ? "selected" : ""}>-- ${placeholderLabel} (Empty) --</option>`
  ];

  let foundInSaved = false;
  state.savedPlayers.forEach((savedName) => {
   const isSel = !isInlineAdding && savedName.toLowerCase() === currentName.toLowerCase();
   if (isSel) foundInSaved = true;
   optionsHtml.push(`<option value="${escapeHtml(savedName)}" ${isSel ? "selected" : ""}>${escapeHtml(savedName)}</option>`);
  });
  if (!foundInSaved && !isGenericPlaceholder(currentName)) {
   optionsHtml.push(`<option value="${escapeHtml(currentName)}" ${!isInlineAdding ? "selected" : ""}>${escapeHtml(currentName)}</option>`);
  }
  optionsHtml.push(`<option value="__ADD_NEW__" ${isInlineAdding ? "selected" : ""}>+ Add / Type New Name...</option>`);

  const card = document.createElement("div");
  card.className = "player-slot-card" + (isDup ? " duplicate" : "");
  card.innerHTML = `
   <div class="player-slot-main">
    <span class="player-badge">${idx + 1}</span>
    <select class="player-select" data-slot-select="${idx}" aria-label="Select player for position ${idx + 1}">${optionsHtml.join("")}</select>
   </div>
   ${
    isInlineAdding
     ? `<div class="custom-inline-row"><input type="text" class="custom-inline-input" data-inline-input="${idx}" placeholder="Type name & press Save..." maxlength="26" /><button type="button" class="btn btn-primary btn-sm" data-inline-save="${idx}">Save</button><button type="button" class="btn btn-sm" data-inline-cancel="${idx}">Cancel</button></div>`
     : ""
   }
  `;
  rosterGrid.appendChild(card);
 }

 if (inlineAddSlotIdx !== null) {
  const inp = rosterGrid.querySelector(`input[data-inline-input="${inlineAddSlotIdx}"]`);
  if (inp) inp.focus();
 }
}

function renderStandings() {
 const cfg = getActiveConfig();
 const games = cfg.games;
 const currentScores = state.scores[state.format];
 const stats = [];
 for (let idx = 0; idx < state.playerCount; idx++) {
  stats.push({ idx, name: state.players[idx] || `Player ${idx + 1}`, played: 0, wins: 0, ptsFor: 0, ptsAgainst: 0 });
 }
 games.forEach((g, idx) => {
  const sc = currentScores[idx];
  if (sc.a === 0 && sc.b === 0) return;
  const complete = isMatchComplete(sc.a, sc.b, state.target);
  g.teamA.forEach((p) => {
   if (!stats[p]) return;
   stats[p].played += 1;
   stats[p].ptsFor += sc.a;
   stats[p].ptsAgainst += sc.b;
   if (complete && sc.a > sc.b) stats[p].wins += 1;
  });
  g.teamB.forEach((p) => {
   if (!stats[p]) return;
   stats[p].played += 1;
   stats[p].ptsFor += sc.b;
   stats[p].ptsAgainst += sc.a;
   if (complete && sc.b > sc.a) stats[p].wins += 1;
  });
 });

 stats.forEach((s) => {
  s.diff = s.ptsFor - s.ptsAgainst;
  s.winPct = s.played > 0 ? (s.wins / s.played) * 100 : 0;
  s.avgPts = s.played > 0 ? s.ptsFor / s.played : 0;
 });

 if (cfg.equalGames) {
  stats.sort((a, b) => b.wins - a.wins || b.diff - a.diff || b.ptsFor - a.ptsFor);
  document.getElementById("rankingCriteriaText").textContent = "Ranked by Wins, then Point Differential (+/-)";
  document.getElementById("standingsHead").innerHTML =
   '<tr><th>#</th><th>Player</th><th class="num">GP</th><th class="num">Wins</th><th class="num">Pts For</th><th class="num">Pts Agst</th><th class="num">+/-</th></tr>';
  document.getElementById("standingsBody").innerHTML = stats
   .map(
    (s, r) =>
     `<tr class="${r === 0 && s.played > 0 ? "rank-1" : ""}"><td>${r + 1}</td><td><strong>${escapeHtml(s.name)}</strong></td><td class="num">${s.played}</td><td class="num">${s.wins}</td><td class="num">${s.ptsFor}</td><td class="num">${s.ptsAgainst}</td><td class="num">${s.diff > 0 ? "+" + s.diff : s.diff}</td></tr>`
   )
   .join("");
 } else {
  stats.sort((a, b) => b.winPct - a.winPct || b.avgPts - a.avgPts || b.diff - a.diff);
  document.getElementById("rankingCriteriaText").textContent = "Ranked by Win %, then Avg Points/Game";
  document.getElementById("standingsHead").innerHTML =
   '<tr><th>#</th><th>Player</th><th class="num">GP</th><th class="num">Wins</th><th class="num">Win %</th><th class="num">Avg Pts</th><th class="num">+/-</th></tr>';
  document.getElementById("standingsBody").innerHTML = stats
   .map(
    (s, r) =>
     `<tr class="${r === 0 && s.played > 0 ? "rank-1" : ""}"><td>${r + 1}</td><td><strong>${escapeHtml(s.name)}</strong></td><td class="num">${s.played}</td><td class="num">${s.wins}</td><td class="num">${s.winPct.toFixed(0)}%</td><td class="num">${s.avgPts.toFixed(1)}</td><td class="num">${s.diff > 0 ? "+" + s.diff : s.diff}</td></tr>`
   )
   .join("");
 }

 updateResetButtonState();
}

function renderDashboard() {
 const cfg = getActiveConfig();
 const isSingle = state.format === "4_1game";
 document.getElementById("appBannerTitle").textContent = isSingle
  ? "Single Match Pickleball Scorekeeper"
  : `${state.playerCount}-Player Pickleball Round Robin & Live Scorekeeper`;

 document.querySelectorAll("#playerCountSelector button").forEach((btn) => {
  const isBtnSingle = btn.dataset.single === "1";
  if (isSingle) {
   btn.classList.toggle("active", isBtnSingle);
  } else {
   btn.classList.toggle("active", !isBtnSingle && Number(btn.dataset.count) === state.playerCount);
  }
 });

 const formatSelector = document.getElementById("formatSelector");
 formatSelector.innerHTML = "";
 Object.keys(FORMAT_CONFIGS).forEach((key) => {
  if (FORMAT_CONFIGS[key].playerCount !== state.playerCount) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.format = key;
  btn.textContent = FORMAT_CONFIGS[key].label;
  btn.classList.toggle("active", key === state.format);
  formatSelector.appendChild(btn);
 });

 document.querySelectorAll("#targetSelector button").forEach((btn) =>
  btn.classList.toggle("active", Number(btn.dataset.target) === state.target)
 );

 renderClubDrawer();
 renderRosterSlots();

 const games = cfg.games;
 if (!state.scores[state.format] || state.scores[state.format].length !== games.length) {
  state.scores[state.format] = Array(games.length).fill(null).map(() => ({ a: 0, b: 0 }));
 }
 const currentScores = state.scores[state.format];
 document.getElementById("scheduleHeading").textContent = cfg.heading;
 const matchesGrid = document.getElementById("matchesGrid");
 matchesGrid.innerHTML = "";

 games.forEach((g, idx) => {
  const sc = currentScores[idx];
  const complete = isMatchComplete(sc.a, sc.b, state.target);
  const aWon = complete && sc.a > sc.b;
  const bWon = complete && sc.b > sc.a;
  const sitHtml =
   g.sit && g.sit.length > 0
    ? `<span class="sit-badge">Sitting: ${escapeHtml(g.sit.map((i) => state.players[i]).join(", "))}</span>`
    : `<span class="sit-badge all-playing">All ${state.playerCount} Playing</span>`;

  const card = document.createElement("div");
  card.className = "match-card" + (complete ? " completed" : "");
  card.innerHTML = `
   <div class="match-top"><span class="game-tag">Game ${g.id} ${complete ? "• Final" : ""}</span>${sitHtml}</div>
   <div class="team-row ${aWon ? "winner" : ""}">
    <div class="team-names"><div>${escapeHtml(state.players[g.teamA[0]])} &amp; ${escapeHtml(state.players[g.teamA[1]])}</div><div class="team-sub">Team Green (${g.teamA[0] + 1} &amp; ${g.teamA[1] + 1})</div></div>
    <div class="score-stepper">
     <button type="button" class="step-btn" data-action="dec" data-game="${idx}" data-team="a">−</button>
     <input type="number" min="0" max="99" class="score-box" value="${sc.a}" data-score-input="1" data-game="${idx}" data-team="a" />
     <button type="button" class="step-btn plus" data-action="inc" data-game="${idx}" data-team="a">+</button>
    </div>
   </div>
   <div class="team-row ${bWon ? "winner" : ""}">
    <div class="team-names"><div>${escapeHtml(state.players[g.teamB[0]])} &amp; ${escapeHtml(state.players[g.teamB[1]])}</div><div class="team-sub">Team Orange (${g.teamB[0] + 1} &amp; ${g.teamB[1] + 1})</div></div>
    <div class="score-stepper">
     <button type="button" class="step-btn" data-action="dec" data-game="${idx}" data-team="b">−</button>
     <input type="number" min="0" max="99" class="score-box" value="${sc.b}" data-score-input="1" data-game="${idx}" data-team="b" />
     <button type="button" class="step-btn plus" data-action="inc" data-game="${idx}" data-team="b">+</button>
    </div>
   </div>
   <button type="button" class="btn btn-accent" data-action="live" data-game="${idx}">Open Live Doubles Scorekeeper</button>
  `;
  matchesGrid.appendChild(card);
 });

 renderStandings();
}

function handleAddClubNames() {
 const inp = document.getElementById("newClubNameInput");
 const parts = (inp.value || "").split(",").map((s) => s.trim()).filter(Boolean);
 if (parts.length === 0) return;
 parts.forEach((name) => {
  addNameToSavedRoster(name);
  for (let i = 0; i < state.playerCount; i++) {
   if (isGenericPlaceholder(state.players[i])) {
    state.players[i] = name;
    break;
   }
  }
 });
 inp.value = "";
 saveState();
 renderDashboard();
}

function commitInlineName(slotIdx) {
 const inp = document.querySelector(`input[data-inline-input="${slotIdx}"]`);
 const typed = inp ? inp.value.trim() : "";
 if (typed) {
  state.players[slotIdx] = typed;
  addNameToSavedRoster(typed);
 }
 inlineAddSlotIdx = null;
 saveState();
 renderDashboard();
}

configureTtsCallbacks({
 onBeforeSpeak: abortRecognitionForTts,
 onAfterSpeak: () => {
  if (isMicEnabled() && getLiveMatch()) scheduleMicRestart(350);
 }
});

configureVoiceHandlers({
 isMatchActive: () => !!getLiveMatch(),
 hasHistory: () => {
  const m = getLiveMatch();
  return !!m && m.history.length > 0;
 },
 onTeamWin: (team) => handleRallyWin(team),
 onUndo: () => undoLastRally(),
 onStateChange: () => renderLiveMatch()
});

setOnCloseDashboard(renderDashboard);

// ---- Cloud Sync Auth Event Listeners ----
document.getElementById("authSendLinkBtn")?.addEventListener("click", async () => {
 const emailInput = document.getElementById("authEmailInput");
 const email = (emailInput?.value || "").trim();
 if (!email) {
  setAuthMessage("Please enter your email address first.", true);
  return;
 }
 setAuthMessage("Sending magic link...");
 const { ok, error } = await sendMagicLink(email);
 if (ok) {
  setAuthMessage("Check your email and tap the sign-in link on this device.");
 } else {
  setAuthMessage(`Could not send link: ${error}`, true);
 }
});

document.getElementById("authEmailInput")?.addEventListener("keydown", (e) => {
 if (e.key === "Enter") {
  e.preventDefault();
  document.getElementById("authSendLinkBtn")?.click();
 }
});

document.getElementById("standingsSyncNowBtn")?.addEventListener("click", async () => {
 const syncBtn = document.getElementById("standingsSyncNowBtn");
 if (syncBtn) syncBtn.disabled = true;
 setStandingsSyncMessage("Syncing with cloud...");
 try {
  const changed = await hydrateFromCloud();
  queueCloudSync();
  if (changed) renderDashboard();
  const timeStr = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  sessionSynced = true;
  updateResetButtonState();
  setStandingsSyncMessage(`Sync triggered — your roster and scores are up to date (${timeStr}).`);
 } catch (e) {
  sessionSynced = false;
  updateResetButtonState();
  setStandingsSyncMessage("Sync failed — please check your connection and try again.", true);
 } finally {
  if (syncBtn) syncBtn.disabled = false;
 }
});

document.getElementById("authSignOutBtn")?.addEventListener("click", async () => {
 const { ok, error } = await signOutCloud();
 if (ok) {
  setAuthMessage("Signed out. Changes will still save locally on this device.");
 } else {
  setAuthMessage(`Sign out failed: ${error}`, true);
 }
});

document.getElementById("playerCountSelector").addEventListener("click", (e) => {
 const btn = e.target.closest("button[data-count]");
 if (!btn) return;
 if (btn.dataset.single === "1") {
  state.playerCount = 4;
  state.format = "4_1game";
 } else {
  const count = Number(btn.dataset.count);
  if (!DEFAULT_FORMAT_BY_COUNT[count]) return;
  state.playerCount = count;
  if (FORMAT_CONFIGS[state.format].playerCount !== count || state.format === "4_1game") {
   state.format = DEFAULT_FORMAT_BY_COUNT[count];
  }
 }
 inlineAddSlotIdx = null;
 markScoresDirty();
 saveState();
 renderDashboard();
});

document.getElementById("formatSelector").addEventListener("click", (e) => {
 const btn = e.target.closest("button[data-format]");
 if (!btn) return;
 state.format = btn.dataset.format;
 state.playerCount = FORMAT_CONFIGS[state.format].playerCount;
 inlineAddSlotIdx = null;
 markScoresDirty();
 saveState();
 renderDashboard();
});

document.getElementById("targetSelector").addEventListener("click", (e) => {
 const btn = e.target.closest("button[data-target]");
 if (!btn) return;
 state.target = Number(btn.dataset.target);
 saveState();
 renderDashboard();
});

document.getElementById("toggleClubDrawerBtn").addEventListener("click", () => {
 clubDrawerOpen = !clubDrawerOpen;
 renderClubDrawer();
 if (clubDrawerOpen) document.getElementById("newClubNameInput").focus();
});

document.getElementById("addClubNameBtn").addEventListener("click", handleAddClubNames);
document.getElementById("newClubNameInput").addEventListener("keydown", (e) => {
 if (e.key === "Enter") { e.preventDefault(); handleAddClubNames(); }
});
document.getElementById("fillLineupFromRosterBtn").addEventListener("click", () => {
 const usedLower = new Set(state.players.slice(0, state.playerCount).map((n) => n.toLowerCase()));
 const available = state.savedPlayers.filter((n) => !usedLower.has(n.toLowerCase()));
 let availIdx = 0;
 for (let i = 0; i < state.playerCount && availIdx < available.length; i++) {
  if (isGenericPlaceholder(state.players[i])) state.players[i] = available[availIdx++];
 }
 saveState();
 renderDashboard();
});
document.getElementById("clearClubRosterBtn").addEventListener("click", () => {
 state.savedPlayers = [];
 saveState();
 renderDashboard();
});
document.getElementById("clubChipsContainer").addEventListener("click", (e) => {
 const btn = e.target.closest("button[data-remove-saved]");
 if (!btn) return;
 const idx = Number(btn.dataset.removeSaved);
 if (idx >= 0 && idx < state.savedPlayers.length) {
  state.savedPlayers.splice(idx, 1);
  saveState();
  renderDashboard();
 }
});

document.getElementById("rosterGrid").addEventListener("change", (e) => {
 const sel = e.target.closest("select[data-slot-select]");
 if (!sel) return;
 const slotIdx = Number(sel.dataset.slotSelect);
 if (sel.value === "__ADD_NEW__") {
  inlineAddSlotIdx = slotIdx;
  renderRosterSlots();
  return;
 }
 inlineAddSlotIdx = null;
 state.players[slotIdx] = sel.value || `Player ${slotIdx + 1}`;
 addNameToSavedRoster(state.players[slotIdx]);
 saveState();
 renderDashboard();
});
document.getElementById("rosterGrid").addEventListener("click", (e) => {
 const saveBtn = e.target.closest("button[data-inline-save]");
 if (saveBtn) { commitInlineName(Number(saveBtn.dataset.inlineSave)); return; }
 const cancelBtn = e.target.closest("button[data-inline-cancel]");
 if (cancelBtn) { inlineAddSlotIdx = null; renderRosterSlots(); }
});
document.getElementById("rosterGrid").addEventListener("keydown", (e) => {
 const inp = e.target.closest("input[data-inline-input]");
 if (!inp) return;
 const slotIdx = Number(inp.dataset.inlineInput);
 if (e.key === "Enter") { e.preventDefault(); commitInlineName(slotIdx); }
 else if (e.key === "Escape") { inlineAddSlotIdx = null; renderRosterSlots(); }
});

document.getElementById("shuffleBtn").addEventListener("click", () => {
 for (let i = state.playerCount - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * (i + 1));
  [state.players[i], state.players[j]] = [state.players[j], state.players[i]];
 }
 inlineAddSlotIdx = null;
 saveState();
 renderDashboard();
});

document.getElementById("resetScoresBtn").addEventListener("click", () => {
 if (!sessionSynced) return;
 state.scores[state.format] = Array(getActiveConfig().games.length).fill(null).map(() => ({ a: 0, b: 0 }));
 sessionSynced = false;
 setStandingsSyncMessage("");
 saveState();
 renderDashboard();
});

document.getElementById("matchesGrid").addEventListener("click", (e) => {
 const btn = e.target.closest("button[data-action]");
 if (!btn) return;
 const gIdx = Number(btn.dataset.game);
 const action = btn.dataset.action;
 if (action === "live") { openLiveMatch(gIdx); return; }
 const sc = state.scores[state.format][gIdx];
 const team = btn.dataset.team;
 if (action === "inc") sc[team] = Math.min(99, sc[team] + 1);
 if (action === "dec") sc[team] = Math.max(0, sc[team] - 1);
 markScoresDirty();
 saveState();
 renderDashboard();
});
document.getElementById("matchesGrid").addEventListener("change", (e) => {
 const inp = e.target.closest("input[data-score-input]");
 if (!inp) return;
 state.scores[state.format][Number(inp.dataset.game)][inp.dataset.team] =
  Math.max(0, Math.min(99, parseInt(inp.value, 10) || 0));
 markScoresDirty();
 saveState();
 renderDashboard();
});

bindLiveMatchEvents();

document.getElementById("toggleVoiceBtn").addEventListener("click", () => {
 state.audio.voiceEnabled = !state.audio.voiceEnabled;
 saveState();
 renderLiveMatch();
});
document.getElementById("toggleMicCmdBtn").addEventListener("click", () => {
 setMicEnabled(!isMicEnabled());
});
document.getElementById("toggleChimeBtn").addEventListener("click", () => {
 state.audio.chimeEnabled = !state.audio.chimeEnabled;
 saveState();
 renderLiveMatch();
});
document.getElementById("refreshVoicesBtn").addEventListener("click", scanVoices);
document.getElementById("voiceSelect").addEventListener("change", (e) => {
 state.audio.selectedVoiceURI = e.target.value;
 saveState();
 scanVoices();
});
document.getElementById("rateSelect").addEventListener("change", (e) => {
 state.audio.rate = Number(e.target.value) || 1.0;
 saveState();
});
document.getElementById("testVoiceBtn").addEventListener("click", () => {
 ensureAudioContext();
 playChime("point");
 speakCallout("Four, two, one. Side out.");
});

if ("speechSynthesis" in window) window.speechSynthesis.onvoiceschanged = scanVoices;

try { loadState(); } catch (e) { console.error("loadState error:", e); }
try { scanVoices(); } catch (e) { console.error("scanVoices error:", e); }
try {
 renderDashboard();
} catch (e) {
 console.error("renderDashboard error:", e);
 const errBox = document.createElement("div");
 errBox.style.cssText =
  "background:#fee2e2;border:2px solid #dc2626;color:#991b1b;padding:12px;border-radius:10px;margin:12px 0;font-weight:700;";
 errBox.textContent = "Render error: " + (e && e.message ? e.message : String(e));
 const dash = document.getElementById("dashboardView");
 if (dash) dash.prepend(errBox);
}

// Initialize Supabase Auth state & cloud hydration
(async () => {
 try {
  const user = await getCurrentUser();
  updateAuthUI(user);
  const changed = await hydrateFromCloud();
  if (changed) renderDashboard();
 } catch (e) {
  console.warn("Cloud init skipped:", e);
 }
})();

onAuthChange(async (event, user) => {
 updateAuthUI(user);
 if (event === "SIGNED_IN" && user) {
  setAuthMessage("Signed in! Syncing with Supabase...");
  const changed = await hydrateFromCloud();
  queueCloudSync();
  if (changed) renderDashboard();
 }
});
