import {
  state,
  teamLabel,
  getActiveConfig,
  isMatchComplete,
  addNameToSavedRoster,
  saveState
} from "./state.js";
import { ensureAudioContext, playChime, scanVoices, speakCallout } from "./audio.js";
import { isMicEnabled, updateMicStatus, stopSpeechRecognition } from "./voice.js";

let liveMatch = null;
let selectedSwapBox = null;
let onCloseDashboardCallback = () => {};
let timerIntervalId = null;

export function setOnCloseDashboard(cb) {
  onCloseDashboardCallback = cb;
}

export function getLiveMatch() {
  return liveMatch;
}

function cloneLiveSnapshot(m) {
  return {
    rule: m.rule,
    scoreA: m.scoreA,
    scoreB: m.scoreB,
    servingTeam: m.servingTeam,
    serverNum: m.serverNum,
    serverSide: m.serverSide,
    endsSwapped: m.endsSwapped,
    midpointTriggered: m.midpointTriggered,
    midpointBannerVisible: m.midpointBannerVisible,
    posA: { ...m.posA },
    posB: { ...m.posB }
  };
}

function formatCalloutDigits(m) {
  if (m.rule === "rally") return `${m.scoreA} - ${m.scoreB}`;
  const srvScore = m.servingTeam === "A" ? m.scoreA : m.scoreB;
  const rcvScore = m.servingTeam === "A" ? m.scoreB : m.scoreA;
  return `${srvScore} - ${rcvScore} - ${m.serverNum}`;
}

export function formatCalloutSpeech(m, prefix = "") {
  const complete = isMatchComplete(m.scoreA, m.scoreB, state.target);
  if (complete) {
    return `${m.scoreA > m.scoreB ? "Team Green" : "Team Orange"} wins, ${m.scoreA} to ${m.scoreB}`;
  }
  if (m.rule === "rally") return `${prefix}${m.scoreA}, ${m.scoreB}`;
  const srvScore = m.servingTeam === "A" ? m.scoreA : m.scoreB;
  const rcvScore = m.servingTeam === "A" ? m.scoreB : m.scoreA;
  return `${prefix}${srvScore}, ${rcvScore}, ${m.serverNum}`;
}

function getBoxPlayer(m, boxKey) {
  const [team, side] = boxKey.split(":");
  return team === "A" ? m.posA[side] : m.posB[side];
}

function setBoxPlayer(m, boxKey, val) {
  const [team, side] = boxKey.split(":");
  if (team === "A") m.posA[side] = val;
  else m.posB[side] = val;
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getElapsedMatchMs(m) {
  if (!m || !m.started || !m.startTimeMs) return 0;
  const endMs = m.finishedTimeMs || Date.now();
  return Math.max(0, endMs - m.startTimeMs);
}

function stopMatchTimerInterval() {
  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }
}

function startMatchTimerInterval() {
  stopMatchTimerInterval();
  timerIntervalId = setInterval(() => {
    if (!liveMatch || !liveMatch.started || liveMatch.finishedTimeMs) return;
    const el = document.getElementById("matchTimerText");
    if (el) el.textContent = `Match Time: ${formatDuration(getElapsedMatchMs(liveMatch))}`;
  }, 1000);
}

export function startLiveMatchTimerAndCallout() {
  if (!liveMatch) return;
  ensureAudioContext();
  if (!liveMatch.started) {
    liveMatch.started = true;
    liveMatch.startTimeMs = Date.now();
    liveMatch.finishedTimeMs = null;
    startMatchTimerInterval();
  }
  renderLiveMatch();
  speakCallout(formatCalloutSpeech(liveMatch));
}

export function openLiveMatch(gameIdx) {
  ensureAudioContext();
  const cfg = getActiveConfig();
  const g = cfg.games[gameIdx];
  const existing = state.scores[state.format][gameIdx];
  const startFresh = existing.a === 0 && existing.b === 0;
  for (let i = 0; i < state.playerCount; i++) addNameToSavedRoster(state.players[i]);
  saveState();

  selectedSwapBox = null;
  liveMatch = {
    gameIdx,
    gameId: g.id,
    sit: g.sit || [],
    rule: "sideout",
    scoreA: startFresh ? 0 : existing.a,
    scoreB: startFresh ? 0 : existing.b,
    servingTeam: "A",
    serverNum: 2,
    serverSide: "Right",
    endsSwapped: false,
    midpointTriggered: false,
    midpointBannerVisible: false,
    started: false,
    startTimeMs: null,
    finishedTimeMs: null,
    posA: { right: g.teamA[0], left: g.teamA[1] },
    posB: { right: g.teamB[0], left: g.teamB[1] },
    history: []
  };

  stopMatchTimerInterval();
  document.getElementById("dashboardView").classList.add("hidden");
  document.getElementById("liveMatchView").classList.remove("hidden");
  window.scrollTo(0, 0);
  scanVoices();
  renderLiveMatch();
}

export function closeLiveMatch(saveToSchedule) {
  stopSpeechRecognition();
  stopMatchTimerInterval();
  const closedGameIdx = liveMatch ? liveMatch.gameIdx : 0;
  const totalGames = getActiveConfig().games.length;
  if (liveMatch) {
    if (liveMatch.started && !liveMatch.finishedTimeMs) {
      liveMatch.finishedTimeMs = Date.now();
    }
    if (saveToSchedule) {
      state.scores[state.format][liveMatch.gameIdx] = { a: liveMatch.scoreA, b: liveMatch.scoreB };
      saveState();
    }
  }
  liveMatch = null;
  selectedSwapBox = null;
  document.getElementById("liveMatchView").classList.add("hidden");
  document.getElementById("dashboardView").classList.remove("hidden");
  onCloseDashboardCallback();

  requestAnimationFrame(() => {
    const matchesGrid = document.getElementById("matchesGrid");
    const cards = matchesGrid ? matchesGrid.querySelectorAll(".match-card") : [];
    const nextIdx = closedGameIdx + 1;
    if (nextIdx < totalGames && cards[nextIdx]) {
      cards[nextIdx].scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      const standingsTable = document.getElementById("standingsBody")?.closest(".card");
      if (standingsTable) {
        standingsTable.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  });
}

export function handleRallyWin(winningTeam) {
  if (!liveMatch) return;
  ensureAudioContext();
  if (isMatchComplete(liveMatch.scoreA, liveMatch.scoreB, state.target)) return;
  liveMatch.history.push(cloneLiveSnapshot(liveMatch));

  let eventPrefix = "";
  let chimeType = "point";

  if (liveMatch.rule === "rally") {
    if (winningTeam === "A") {
      if (liveMatch.servingTeam !== "A") {
        liveMatch.servingTeam = "A";
        liveMatch.serverSide = "Right";
        eventPrefix = "Side out. ";
        chimeType = "sideout";
      } else {
        [liveMatch.posA.right, liveMatch.posA.left] = [liveMatch.posA.left, liveMatch.posA.right];
        liveMatch.serverSide = liveMatch.serverSide === "Right" ? "Left" : "Right";
      }
      liveMatch.scoreA += 1;
    } else {
      if (liveMatch.servingTeam !== "B") {
        liveMatch.servingTeam = "B";
        liveMatch.serverSide = "Right";
        eventPrefix = "Side out. ";
        chimeType = "sideout";
      } else {
        [liveMatch.posB.right, liveMatch.posB.left] = [liveMatch.posB.left, liveMatch.posB.right];
        liveMatch.serverSide = liveMatch.serverSide === "Right" ? "Left" : "Right";
      }
      liveMatch.scoreB += 1;
    }
  } else {
    if (winningTeam === liveMatch.servingTeam) {
      if (winningTeam === "A") {
        liveMatch.scoreA += 1;
        [liveMatch.posA.right, liveMatch.posA.left] = [liveMatch.posA.left, liveMatch.posA.right];
      } else {
        liveMatch.scoreB += 1;
        [liveMatch.posB.right, liveMatch.posB.left] = [liveMatch.posB.left, liveMatch.posB.right];
      }
      liveMatch.serverSide = liveMatch.serverSide === "Right" ? "Left" : "Right";
      eventPrefix = "Point. ";
    } else {
      if (liveMatch.serverNum === 1) {
        liveMatch.serverNum = 2;
        liveMatch.serverSide = liveMatch.serverSide === "Right" ? "Left" : "Right";
        eventPrefix = "Second server. ";
      } else {
        liveMatch.servingTeam = liveMatch.servingTeam === "A" ? "B" : "A";
        liveMatch.serverNum = 1;
        liveMatch.serverSide = "Right";
        eventPrefix = "Side out. ";
        chimeType = "sideout";
      }
    }
  }

  const midpoint = Math.floor(state.target / 2) + 1;
  const maxScore = Math.max(liveMatch.scoreA, liveMatch.scoreB);
  liveMatch.midpointBannerVisible = false;
  if (!liveMatch.midpointTriggered && maxScore === midpoint && !isMatchComplete(liveMatch.scoreA, liveMatch.scoreB, state.target)) {
    liveMatch.midpointTriggered = true;
    liveMatch.midpointBannerVisible = true;
    chimeType = "sideout";
  }
  if (isMatchComplete(liveMatch.scoreA, liveMatch.scoreB, state.target)) chimeType = "win";

  renderLiveMatch();
  playChime(chimeType);
  speakCallout(formatCalloutSpeech(liveMatch, eventPrefix));
}

export function undoLastRally() {
  if (!liveMatch || liveMatch.history.length === 0) return;
  selectedSwapBox = null;
  Object.assign(liveMatch, liveMatch.history.pop());
  renderLiveMatch();
  speakCallout(formatCalloutSpeech(liveMatch, "Undo. "));
}

export function renderLiveMatch() {
  if (!liveMatch) return;
  const m = liveMatch;
  document.getElementById("liveGameTitle").textContent = `Game ${m.gameId} — Live Doubles Scorekeeper`;
  document.getElementById("liveRestingText").textContent =
    m.sit && m.sit.length > 0 ? `Sitting out: ${m.sit.map((i) => state.players[i]).join(", ")}` : "";

  document.querySelectorAll("#scoringRuleSelector button").forEach((btn) =>
    btn.classList.toggle("active", btn.dataset.rule === m.rule)
  );
  document.getElementById("toggleVoiceBtn").textContent = `Voice Callouts: ${state.audio.voiceEnabled ? "ON" : "OFF"}`;

  const micBtn = document.getElementById("toggleMicCmdBtn");
  const micOn = isMicEnabled();
  if (micBtn) {
    micBtn.textContent = `Voice Commands: ${micOn ? "ON" : "OFF"}`;
    micBtn.classList.toggle("btn-primary", micOn);
  }
  if (!micOn) updateMicStatus("", false);

  document.getElementById("toggleChimeBtn").textContent = `Referee Chime: ${state.audio.chimeEnabled ? "ON" : "OFF"}`;
  document.getElementById("rateSelect").value = String(state.audio.rate);
  const preStartWrap = document.getElementById("preMatchStartWrap");
  const activeScoreWrap = document.getElementById("activeScoreWrap");
  if (preStartWrap && activeScoreWrap) {
    preStartWrap.classList.toggle("hidden", !!m.started);
    activeScoreWrap.classList.toggle("hidden", !m.started);
  }
  document.getElementById("calloutDigits").textContent = formatCalloutDigits(m);
  const timerEl = document.getElementById("matchTimerText");
  if (timerEl) {
    timerEl.textContent = `Match Time: ${formatDuration(getElapsedMatchMs(m))}`;
  }

  document.getElementById("nameA_Right").textContent = state.players[m.posA.right];
  document.getElementById("nameA_Left").textContent = state.players[m.posA.left];
  document.getElementById("nameB_Right").textContent = state.players[m.posB.right];
  document.getElementById("nameB_Left").textContent = state.players[m.posB.left];

  const boxMap = { "A:left": "boxA_Left", "A:right": "boxA_Right", "B:right": "boxB_Right", "B:left": "boxB_Left" };
  Object.keys(boxMap).forEach((k) => {
    const el = document.getElementById(boxMap[k]);
    el.classList.remove("active-server", "active-receiver", "selected-swap");
    if (selectedSwapBox === k) el.classList.add("selected-swap");
  });
  ["badgeA_Right", "badgeA_Left", "badgeB_Right", "badgeB_Left"].forEach((id) =>
    document.getElementById(id).classList.add("hidden")
  );

  const courtSideKey = m.serverSide || "Right";
  const isEvenCourt = courtSideKey === "Right";
  const rcvTeam = m.servingTeam === "A" ? "B" : "A";

  document.getElementById(`box${m.servingTeam}_${courtSideKey}`).classList.add("active-server");
  const srvBadge = document.getElementById(`badge${m.servingTeam}_${courtSideKey}`);
  srvBadge.textContent = m.rule === "rally" ? "Server" : `Server ${m.serverNum}`;
  srvBadge.className = "role-badge badge-srv";

  document.getElementById(`box${rcvTeam}_${courtSideKey}`).classList.add("active-receiver");
  const rcvBadge = document.getElementById(`badge${rcvTeam}_${courtSideKey}`);
  rcvBadge.textContent = "Receiver";
  rcvBadge.className = "role-badge badge-rcv";

  const activeServerPlayerIdx =
    m.servingTeam === "A"
      ? isEvenCourt ? m.posA.right : m.posA.left
      : isEvenCourt ? m.posB.right : m.posB.left;
  const activeTeamName = m.servingTeam === "A" ? "Team Green" : "Team Orange";
  document.getElementById("serverStatusText").textContent =
    `${activeTeamName} Serving: ${state.players[activeServerPlayerIdx]} (${courtSideKey} / ${isEvenCourt ? "Even" : "Odd"} Court)`;

  document.getElementById("teamABtnNames").textContent = `${state.players[m.posA.right]} & ${state.players[m.posA.left]}`;
  document.getElementById("teamBBtnNames").textContent = `${state.players[m.posB.right]} & ${state.players[m.posB.left]}`;

  if (m.rule === "rally") {
    document.getElementById("teamAOutcomeTag").textContent = `+1 Point (${m.scoreA + 1} - ${m.scoreB})`;
    document.getElementById("teamBOutcomeTag").textContent = `+1 Point (${m.scoreA} - ${m.scoreB + 1})`;
  } else {
    document.getElementById("teamAOutcomeTag").textContent =
      m.servingTeam === "A"
        ? `+1 Point (${m.scoreA + 1} - ${m.scoreB} - ${m.serverNum})`
        : m.serverNum === 1
        ? `Server 2 (${m.scoreB} - ${m.scoreA} - 2)`
        : `Side Out (${m.scoreA} - ${m.scoreB} - 1)`;
    document.getElementById("teamBOutcomeTag").textContent =
      m.servingTeam === "B"
        ? `+1 Point (${m.scoreB + 1} - ${m.scoreA} - ${m.serverNum})`
        : m.serverNum === 1
        ? `Server 2 (${m.scoreA} - ${m.scoreB} - 2)`
        : `Side Out (${m.scoreB} - ${m.scoreA} - 1)`;
  }

  const complete = isMatchComplete(m.scoreA, m.scoreB, state.target);
  const winBanner = document.getElementById("winBanner");
  if (complete) {
    const winnerLabel =
      m.scoreA > m.scoreB
        ? `Team Green (${state.players[m.posA.right]} & ${state.players[m.posA.left]})`
        : `Team Orange (${state.players[m.posB.right]} & ${state.players[m.posB.left]})`;
    winBanner.textContent = `Match Complete! ${winnerLabel} wins ${m.scoreA} – ${m.scoreB}. Tap "Finish & Save Score" above.`;
    winBanner.classList.remove("hidden");
  } else {
    winBanner.classList.add("hidden");
  }

  const courtGrid = document.querySelector(".court-grid");
  const rallyActions = document.querySelector(".rally-actions");
  const swapTeamPlayersRow = document.getElementById("swapTeamPlayersRow");
  if (courtGrid) courtGrid.classList.toggle("ends-swapped", !!m.endsSwapped);
  if (rallyActions) rallyActions.classList.toggle("ends-swapped", !!m.endsSwapped);
  if (swapTeamPlayersRow) swapTeamPlayersRow.classList.toggle("ends-swapped", !!m.endsSwapped);

  const midpointBanner = document.getElementById("midpointBanner");
  if (midpointBanner) {
    const midpoint = Math.floor(state.target / 2) + 1;
    if (m.midpointBannerVisible && !complete) {
      midpointBanner.textContent = `Midpoint (${midpoint} pts) — Tap "⇄ Swap Ends" if teams are switching sides.`;
      midpointBanner.classList.remove("hidden");
    } else {
      midpointBanner.classList.add("hidden");
    }
  }

  document.getElementById("undoRallyBtn").disabled = m.history.length === 0;
}

export function bindLiveMatchEvents() {
  document.querySelector(".court-grid").addEventListener("click", (e) => {
    const box = e.target.closest(".service-box[data-box]");
    if (!box || !liveMatch) return;
    const boxKey = box.dataset.box;
    if (!selectedSwapBox) {
      selectedSwapBox = boxKey;
      renderLiveMatch();
      return;
    }
    if (selectedSwapBox === boxKey) {
      selectedSwapBox = null;
      renderLiveMatch();
      return;
    }
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    const p1 = getBoxPlayer(liveMatch, selectedSwapBox);
    const p2 = getBoxPlayer(liveMatch, boxKey);
    setBoxPlayer(liveMatch, selectedSwapBox, p2);
    setBoxPlayer(liveMatch, boxKey, p1);
    selectedSwapBox = null;
    renderLiveMatch();
  });

  document.getElementById("startMatchBtn").addEventListener("click", startLiveMatchTimerAndCallout);
  document.getElementById("backToScheduleBtn").addEventListener("click", () => closeLiveMatch(false));
  document.getElementById("finishSaveBtn").addEventListener("click", () => closeLiveMatch(true));
  document.getElementById("teamARallyBtn").addEventListener("click", () => handleRallyWin("A"));
  document.getElementById("teamBRallyBtn").addEventListener("click", () => handleRallyWin("B"));
  document.getElementById("undoRallyBtn").addEventListener("click", undoLastRally);

  document.getElementById("scoringRuleSelector").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-rule]");
    if (!btn || !liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    liveMatch.rule = btn.dataset.rule;
    renderLiveMatch();
  });

  document.getElementById("swapEndsBtn").addEventListener("click", () => {
    if (!liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    liveMatch.endsSwapped = !liveMatch.endsSwapped;
    renderLiveMatch();
  });

  document.getElementById("swapTeamASidesBtn").addEventListener("click", () => {
    if (!liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    [liveMatch.posA.right, liveMatch.posA.left] = [liveMatch.posA.left, liveMatch.posA.right];
    renderLiveMatch();
  });

  document.getElementById("swapTeamBSidesBtn").addEventListener("click", () => {
    if (!liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    [liveMatch.posB.right, liveMatch.posB.left] = [liveMatch.posB.left, liveMatch.posB.right];
    renderLiveMatch();
  });

  document.getElementById("swapFirstServerBtn").addEventListener("click", () => {
    if (!liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    liveMatch.servingTeam = liveMatch.servingTeam === "A" ? "B" : "A";
    renderLiveMatch();
    speakCallout(formatCalloutSpeech(liveMatch));
  });

  document.getElementById("toggleServerNumBtn").addEventListener("click", () => {
    if (!liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    liveMatch.serverNum = liveMatch.serverNum === 1 ? 2 : 1;
    renderLiveMatch();
    speakCallout(formatCalloutSpeech(liveMatch));
  });

  document.getElementById("toggleServerSideBtn").addEventListener("click", () => {
    if (!liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    liveMatch.serverSide = liveMatch.serverSide === "Right" ? "Left" : "Right";
    renderLiveMatch();
  });

  document.getElementById("resetDefaultSidesBtn").addEventListener("click", () => {
    if (!liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    const g = getActiveConfig().games[liveMatch.gameIdx];
    liveMatch.posA = { right: g.teamA[0], left: g.teamA[1] };
    liveMatch.posB = { right: g.teamB[0], left: g.teamB[1] };
    selectedSwapBox = null;
    renderLiveMatch();
  });

  document.getElementById("restartLiveMatchBtn").addEventListener("click", () => {
    if (!liveMatch) return;
    liveMatch.history.push(cloneLiveSnapshot(liveMatch));
    liveMatch.scoreA = 0;
    liveMatch.scoreB = 0;
    liveMatch.servingTeam = "A";
    liveMatch.serverNum = 2;
    liveMatch.serverSide = "Right";
    liveMatch.midpointTriggered = false;
    liveMatch.midpointBannerVisible = false;
    selectedSwapBox = null;
    renderLiveMatch();
    speakCallout(formatCalloutSpeech(liveMatch));
  });
}
