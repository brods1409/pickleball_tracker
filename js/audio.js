import { state } from "./state.js";

let availableVoices = [];
let activeUtterance = null;
let audioCtx = null;
let isTtsSpeaking = false;
let ttsCallbacks = {
  onBeforeSpeak: () => {},
  onAfterSpeak: () => {}
};

export function configureTtsCallbacks({ onBeforeSpeak, onAfterSpeak }) {
  if (onBeforeSpeak) ttsCallbacks.onBeforeSpeak = onBeforeSpeak;
  if (onAfterSpeak) ttsCallbacks.onAfterSpeak = onAfterSpeak;
}

export function getIsTtsSpeaking() {
  return isTtsSpeaking;
}

export function ensureAudioContext() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  } catch (e) {
    return null;
  }
}

export function playChime(type) {
  if (!state.audio.chimeEnabled) return;
  const ctx = ensureAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes =
    type === "win"
      ? [523.25, 659.25, 783.99, 1046.5]
      : type === "sideout"
        ? [440, 349.23]
        : [587.33, 783.99];

  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now + idx * 0.09);
    gain.gain.setValueAtTime(0.001, now + idx * 0.09);
    gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.09 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + idx * 0.09);
    osc.stop(now + idx * 0.09 + 0.24);
  });
}

function playSynthFallback(text) {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const syllables = Math.min(6, Math.max(2, text.split(/[\s,-]+/).filter(Boolean).length));
  for (let i = 0; i < syllables; i++) {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(145 + (i % 2) * 18, now + i * 0.16);
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(750 + (i % 3) * 260, now + i * 0.16);
    filter.Q.value = 4.5;
    gain.gain.setValueAtTime(0.001, now + i * 0.16);
    gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.16 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.13);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + i * 0.16);
    osc.stop(now + i * 0.16 + 0.14);
  }
}

export function scanVoices() {
  const select = document.getElementById("voiceSelect");
  const pill = document.getElementById("voiceStatusPill");
  if (!select || !pill) return;

  if (!("speechSynthesis" in window)) {
    availableVoices = [];
    select.innerHTML = '<option value="">Web Speech API not supported</option>';
    pill.textContent = "Speech API unavailable — using Web Audio fallback";
    pill.className = "status-pill warn";
    return;
  }

  const rawVoices = window.speechSynthesis.getVoices() || [];
  const sorted = [...rawVoices].sort((a, b) => {
    const aEn = (a.lang || "").toLowerCase().startsWith("en") ? 0 : 1;
    const bEn = (b.lang || "").toLowerCase().startsWith("en") ? 0 : 1;
    if (aEn !== bEn) return aEn - bEn;
    return (a.name || "").localeCompare(b.name || "");
  });

  availableVoices = sorted;
  if (sorted.length === 0) {
    select.innerHTML = '<option value="">No phone voices exposed in this frame</option>';
    pill.textContent = "No device voices detected — using built-in synth fallback";
    pill.className = "status-pill warn";
    return;
  }

  select.innerHTML = "";
  sorted.forEach((v) => {
    const opt = document.createElement("option");
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    select.appendChild(opt);
  });

  if (state.audio.selectedVoiceURI && sorted.some((v) => v.voiceURI === state.audio.selectedVoiceURI)) {
    select.value = state.audio.selectedVoiceURI;
  } else {
    const preferred = sorted.find((v) => /en[-_](AU|GB|US)/i.test(v.lang)) || sorted[0];
    if (preferred) {
      state.audio.selectedVoiceURI = preferred.voiceURI;
      select.value = preferred.voiceURI;
    }
  }

  const activeObj = sorted.find((v) => v.voiceURI === select.value);
  pill.textContent = activeObj
    ? `Phone Voice Ready: ${activeObj.name} (${activeObj.lang})`
    : `${sorted.length} device voices available`;
  pill.className = "status-pill";
}

export function speakCallout(text) {
  if (!state.audio.voiceEnabled) return;
  if (!("speechSynthesis" in window) || availableVoices.length === 0) {
    playSynthFallback(text);
    return;
  }
  try {
    isTtsSpeaking = true;
    ttsCallbacks.onBeforeSpeak();
    window.speechSynthesis.cancel();

    const utter = new SpeechSynthesisUtterance(text);
    const chosen = availableVoices.find((v) => v.voiceURI === state.audio.selectedVoiceURI);
    if (chosen) {
      utter.voice = chosen;
      utter.lang = chosen.lang;
    }
    utter.rate = Number(state.audio.rate) || 1.0;
    utter.pitch = 1.0;
    utter.volume = 1.0;

    let started = false;
    const finishTts = () => {
      isTtsSpeaking = false;
      ttsCallbacks.onAfterSpeak();
    };

    utter.onstart = () => { started = true; };
    utter.onend = finishTts;
    utter.onerror = () => {
      finishTts();
      if (!started) playSynthFallback(text);
    };

    activeUtterance = utter;
    window.speechSynthesis.speak(utter);

    setTimeout(() => {
      if (!started && !window.speechSynthesis.speaking) {
        finishTts();
        playSynthFallback(text);
      }
    }, 650);
  } catch (e) {
    isTtsSpeaking = false;
    playSynthFallback(text);
  }
}
