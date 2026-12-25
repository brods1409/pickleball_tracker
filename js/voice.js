import { getIsTtsSpeaking } from "./audio.js";

let micCmdEnabled = false;
let recognition = null;
let lastCmdTime = 0;
let micRestartTimer = null;

let handlers = {
  isMatchActive: () => false,
  hasHistory: () => false,
  onTeamWin: () => {},
  onUndo: () => {},
  onStateChange: () => {}
};

export function configureVoiceHandlers(nextHandlers) {
  handlers = { ...handlers, ...nextHandlers };
}

export function isMicEnabled() {
  return micCmdEnabled;
}

export function setMicEnabled(next) {
  micCmdEnabled = !!next;
  if (micCmdEnabled) {
    startSpeechRecognition();
  } else {
    stopSpeechRecognition();
  }
  handlers.onStateChange();
}

export function abortRecognitionForTts() {
  if (recognition) {
    try { recognition.abort(); } catch (e) {}
  }
}

export function updateMicStatus(text, isWarn) {
  const pill = document.getElementById("micStatusPill");
  if (!pill) return;
  if (!micCmdEnabled) {
    pill.classList.add("hidden");
    return;
  }
  pill.textContent = text;
  pill.className = isWarn ? "status-pill warn" : "status-pill";
}

export function scheduleMicRestart(delayMs) {
  if (micRestartTimer) clearTimeout(micRestartTimer);
  micRestartTimer = setTimeout(() => {
    if (micCmdEnabled && handlers.isMatchActive() && !getIsTtsSpeaking()) {
      startSpeechRecognition();
    }
  }, delayMs || 250);
}

function processVoiceTranscript(rawTranscript) {
  if (!handlers.isMatchActive() || !micCmdEnabled || getIsTtsSpeaking()) return;
  const now = Date.now();
  if (now - lastCmdTime < 1400) return;

  const clean = rawTranscript
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return;

  // Accepts "Team Red" / "Red" (plus common homophones) and "Team Orange" / "Orange"
  if (/\b(?:team\s+)?(red|read|rad)\b/.test(clean)) {
    lastCmdTime = now;
    updateMicStatus(`Heard: "${rawTranscript.trim()}" → Team Red`, false);
    handlers.onTeamWin("A");
  } else if (/\b(?:team\s+)?(orange|oranges)\b/.test(clean)) {
    lastCmdTime = now;
    updateMicStatus(`Heard: "${rawTranscript.trim()}" → Team Orange`, false);
    handlers.onTeamWin("B");
  } else if (/\bundo\b/.test(clean) && handlers.hasHistory()) {
    lastCmdTime = now;
    updateMicStatus(`Heard: "${rawTranscript.trim()}" → Undo`, false);
    handlers.onUndo();
  } else {
    updateMicStatus(`Listening... (heard: "${rawTranscript.trim()}")`, false);
  }
}

export function startSpeechRecognition() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    micCmdEnabled = false;
    handlers.onStateChange();
    alert("Speech Recognition is not supported in this browser. Try Chrome on Android or Windows.");
    return;
  }

  if (recognition) {
    try { recognition.abort(); } catch (e) {}
  }

  const rec = new SpeechRec();
  rec.lang = "en-AU";
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  rec.onstart = () => {
    updateMicStatus('Listening for "Team Red" / "Team Orange" / "Undo"...', false);
  };
  rec.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      processVoiceTranscript(transcript);
    }
  };
  rec.onerror = (event) => {
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      micCmdEnabled = false;
      handlers.onStateChange();
      alert("Microphone permission was blocked. Please allow microphone access in Chrome site settings.");
    } else if (event.error !== "aborted" && micCmdEnabled && handlers.isMatchActive() && !getIsTtsSpeaking()) {
      updateMicStatus(`Mic paused (${event.error}) — reconnecting...`, true);
      scheduleMicRestart(600);
    }
  };
  rec.onend = () => {
    if (micCmdEnabled && handlers.isMatchActive() && !getIsTtsSpeaking()) {
      scheduleMicRestart(250);
    }
  };

  recognition = rec;
  try { rec.start(); } catch (e) {}
}

export function stopSpeechRecognition() {
  if (micRestartTimer) clearTimeout(micRestartTimer);
  if (recognition) {
    try { recognition.abort(); } catch (e) {}
    recognition = null;
  }
  updateMicStatus("", false);
}
