/* ==========================================================================
   Stilldesk — Mental Focus & Study Timer App
   Pure Vanilla JavaScript · Zero Dependencies · Works Offline
   Equal Co-Credit: CMR School, Kundapally & Powered by Oroindia.com
   ========================================================================== */

(function () {
  "use strict";

  var STORAGE_KEY = "stilldesk_state_v1";

  var PRESETS = {
    classic: { focus: 25, short: 5, long: 15, rounds: 4, label: "Classic 25 / 5" },
    deep: { focus: 45, short: 10, long: 20, rounds: 4, label: "Deep 45 / 10" },
    sprint: { focus: 50, short: 10, long: 25, rounds: 3, label: "Sprint 50 / 10" }
  };

  function getTodayKey() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function defaultState() {
    return {
      theme: "daylight",
      chimeOn: true,
      preset: "classic",
      custom: { focus: 25, short: 5, long: 15, rounds: 4 },
      tasks: [],
      activeTaskId: null,
      logs: [],
      readiness: {}
    };
  }

  function loadState() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      var parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed || {});
    } catch (e) {
      return defaultState();
    }
  }

  function saveState(state) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      /* Ignore storage quota or private-mode errors */
    }
  }

  var state = loadState();

  /* ---------- Theme Management (Shared) ---------- */
  function applyTheme(theme) {
    state.theme = theme === "evening" ? "evening" : "daylight";
    if (state.theme === "evening") {
      document.documentElement.setAttribute("data-theme", "evening");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    var buttons = document.querySelectorAll("[data-theme-toggle]");
    buttons.forEach(function (btn) {
      btn.textContent = state.theme === "evening" ? "Daylight Mode" : "Evening Mode";
      btn.setAttribute("aria-pressed", state.theme === "evening" ? "true" : "false");
    });
  }

  function initThemeAndNav() {
    applyTheme(state.theme);

    document.querySelectorAll("[data-theme-toggle]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyTheme(state.theme === "evening" ? "daylight" : "evening");
        saveState(state);
      });
    });

    var navToggle = document.getElementById("navToggle");
    var siteNav = document.getElementById("siteNav");
    if (navToggle && siteNav) {
      navToggle.addEventListener("click", function () {
        var open = siteNav.classList.toggle("is-open");
        navToggle.setAttribute("aria-expanded", open ? "true" : "false");
        navToggle.textContent = open ? "Close" : "Menu";
      });
    }
  }

  /* ---------- Shared Dial Geometry & Ring Motion Helpers ---------- */
  function formatClock(totalSeconds) {
    var clamped = Math.max(0, Math.ceil(totalSeconds));
    var mins = Math.floor(clamped / 60);
    var secs = clamped % 60;
    return String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
  }

  function renderDialTicks(groupEl, cx, cy, outerR, innerMinor, innerMajor) {
    if (!groupEl) return;
    var ns = "http://www.w3.org/2000/svg";
    groupEl.innerHTML = "";
    for (var i = 0; i < 60; i++) {
      var angle = (i * 6 - 90) * (Math.PI / 180);
      var isMajor = i % 5 === 0;
      var r1 = outerR;
      var r2 = isMajor ? innerMajor : innerMinor;
      var line = document.createElementNS(ns, "line");
      line.setAttribute("x1", (cx + r1 * Math.cos(angle)).toFixed(2));
      line.setAttribute("y1", (cy + r1 * Math.sin(angle)).toFixed(2));
      line.setAttribute("x2", (cx + r2 * Math.cos(angle)).toFixed(2));
      line.setAttribute("y2", (cy + r2 * Math.sin(angle)).toFixed(2));
      line.setAttribute("class", isMajor ? "ring-tick ring-tick--major" : "ring-tick");
      groupEl.appendChild(line);
    }
  }

  function updateRingVisual(progressEl, beadEl, cx, cy, radius, ratioRemaining) {
    var safeRatio = Math.max(0, Math.min(1, ratioRemaining));
    var circumference = 2 * Math.PI * radius;
    if (progressEl) {
      progressEl.setAttribute("stroke-dasharray", circumference.toFixed(3));
      progressEl.setAttribute(
        "stroke-dashoffset",
        (circumference * (1 - safeRatio)).toFixed(3)
      );
    }
    if (beadEl) {
      /* Bead travels clockwise matching the remaining arc end */
      var theta = (-90 + safeRatio * 360) * (Math.PI / 180);
      beadEl.setAttribute("cx", (cx + radius * Math.cos(theta)).toFixed(2));
      beadEl.setAttribute("cy", (cy + radius * Math.sin(theta)).toFixed(2));
    }
  }

  function computeStreak(logs) {
    if (!logs || logs.length === 0) return 0;
    var days = {};
    logs.forEach(function (entry) {
      if (entry.dateKey) days[entry.dateKey] = true;
    });
    var streak = 0;
    var cursor = new Date();
    var todayKey = getTodayKey();
    if (!days[todayKey]) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (true) {
      var m = String(cursor.getMonth() + 1).padStart(2, "0");
      var d = String(cursor.getDate()).padStart(2, "0");
      var key = cursor.getFullYear() + "-" + m + "-" + d;
      if (days[key]) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  /* ==========================================================================
     HOME PAGE (index.html)
     ========================================================================== */
  function initHomePage() {
    /* 1. Working Pomodoro Preview Dial with continuous 60fps ring motion */
    var ticks = document.getElementById("previewTicks");
    var progress = document.getElementById("previewProgress");
    var bead = document.getElementById("previewBead");
    var timeEl = document.getElementById("previewTime");
    var stateEl = document.getElementById("previewState");
    var toggleBtn = document.getElementById("previewToggle");
    var resetBtn = document.getElementById("previewReset");

    renderDialTicks(ticks, 130, 130, 117, 113, 109);

    var totalMs = 25 * 60 * 1000;
    var remainingMs = totalMs;
    var running = false;
    var endTimestamp = 0;
    var rafId = 0;

    function drawPreview() {
      var ratio = remainingMs / totalMs;
      updateRingVisual(progress, bead, 130, 130, 102, ratio);
      timeEl.textContent = formatClock(remainingMs / 1000);
    }

    function stepPreview() {
      if (!running) return;
      remainingMs = Math.max(0, endTimestamp - Date.now());
      drawPreview();
      if (remainingMs <= 0) {
        running = false;
        stateEl.textContent = "Cycle complete";
        toggleBtn.textContent = "Start Preview";
        return;
      }
      rafId = window.requestAnimationFrame(stepPreview);
    }

    if (toggleBtn && resetBtn) {
      toggleBtn.addEventListener("click", function () {
        if (running) {
          running = false;
          window.cancelAnimationFrame(rafId);
          remainingMs = Math.max(0, endTimestamp - Date.now());
          stateEl.textContent = "Paused";
          toggleBtn.textContent = "Resume Preview";
          drawPreview();
        } else {
          if (remainingMs <= 0) remainingMs = totalMs;
          running = true;
          endTimestamp = Date.now() + remainingMs;
          stateEl.textContent = "In focus";
          toggleBtn.textContent = "Pause";
          stepPreview();
        }
      });

      resetBtn.addEventListener("click", function () {
        running = false;
        window.cancelAnimationFrame(rafId);
        remainingMs = totalMs;
        stateEl.textContent = "Focus preview";
        toggleBtn.textContent = "Start Preview";
        drawPreview();
      });
    }

    drawPreview();

    /* 2. Interactive Top-Down Desk Station Map */
    var stations = {
      timer: {
        title: "Working Pomodoro Timer Desk",
        body: "A full-size SVG progress ring with smooth orbiting motion, drift-free timing, custom session lengths, a pin-able task sheet, subtle synthesized desk audio, and a private local study log.",
        label: "Go to Focus Timer →",
        href: "timer.html"
      },
      science: {
        title: "Focus Science & Interactive Curves",
        body: "Explore attention residue with a live hourly cost slider, compare 90-minute alertness waves across study cadences, and prepare your desk with a saved readiness checklist.",
        label: "Read the Science →",
        href: "science.html"
      },
      credits: {
        title: "Purpose, Principles & Equal Credits",
        body: "Read about our distraction-free static philosophy, keyboard shortcuts, local JSON data backup, and equal project stewardship by CMR School, Kundapally and Powered by Oroindia.com.",
        label: "Open About Page →",
        href: "about.html"
      }
    };

    var stationTitle = document.getElementById("stationTitle");
    var stationBody = document.getElementById("stationBody");
    var stationLink = document.getElementById("stationLink");
    var hotspots = document.querySelectorAll("[data-station]");
    var tabs = document.querySelectorAll("[data-station-tab]");

    function selectStation(key) {
      var info = stations[key];
      if (!info) return;
      stationTitle.textContent = info.title;
      stationBody.textContent = info.body;
      stationLink.textContent = info.label;
      stationLink.setAttribute("href", info.href);

      hotspots.forEach(function (el) {
        el.classList.toggle("is-active", el.getAttribute("data-station") === key);
      });
      tabs.forEach(function (tab) {
        var active = tab.getAttribute("data-station-tab") === key;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", active ? "true" : "false");
      });
    }

    hotspots.forEach(function (el) {
      el.addEventListener("click", function () {
        selectStation(el.getAttribute("data-station"));
      });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectStation(el.getAttribute("data-station"));
        }
      });
    });

    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        selectStation(tab.getAttribute("data-station-tab"));
      });
    });
  }

  /* ==========================================================================
     TIMER PAGE (timer.html)
     ========================================================================== */
  function initTimerPage() {
    /* Elements */
    var ticksEl = document.getElementById("timerTicks");
    var progressEl = document.getElementById("timerProgress");
    var beadEl = document.getElementById("timerBead");
    var breathRing = document.getElementById("timerBreathRing");

    var stateTextEl = document.getElementById("timerStateText");
    var displayEl = document.getElementById("timerDisplay");
    var activeTaskEl = document.getElementById("timerActiveTask");
    var etaEl = document.getElementById("timerEta");

    var startPauseBtn = document.getElementById("startPauseBtn");
    var resetBtn = document.getElementById("resetBtn");
    var skipBtn = document.getElementById("skipBtn");
    var addMinuteBtn = document.getElementById("addMinuteBtn");

    var chimeToggle = document.getElementById("chimeToggle");
    var zenToggle = document.getElementById("zenToggle");
    var testChimeBtn = document.getElementById("testChimeBtn");

    var customDrawer = document.getElementById("customDrawer");
    var customFocus = document.getElementById("customFocus");
    var customShort = document.getElementById("customShort");
    var customLong = document.getElementById("customLong");
    var customRounds = document.getElementById("customRounds");
    var customFocusVal = document.getElementById("customFocusVal");
    var customShortVal = document.getElementById("customShortVal");
    var customLongVal = document.getElementById("customLongVal");
    var customRoundsVal = document.getElementById("customRoundsVal");
    var applyCustomBtn = document.getElementById("applyCustomBtn");

    var roundSummary = document.getElementById("roundSummary");
    var setHint = document.getElementById("setHint");
    var roundBars = document.getElementById("roundBars");

    var phaseNotice = document.getElementById("phaseNotice");
    var phaseNoticeText = document.getElementById("phaseNoticeText");
    var dismissNoticeBtn = document.getElementById("dismissNoticeBtn");

    var taskForm = document.getElementById("taskForm");
    var taskInput = document.getElementById("taskInput");
    var taskEstimate = document.getElementById("taskEstimate");
    var taskList = document.getElementById("taskList");
    var taskEmptyNote = document.getElementById("taskEmptyNote");
    var taskRemainingCount = document.getElementById("taskRemainingCount");

    var soundButtons = document.querySelectorAll("[data-sound]");
    var soundVolume = document.getElementById("soundVolume");
    var soundVolumeVal = document.getElementById("soundVolumeVal");

    var statBlocks = document.getElementById("statBlocks");
    var statMinutes = document.getElementById("statMinutes");
    var statStreak = document.getElementById("statStreak");
    var logList = document.getElementById("logList");
    var logEmptyNote = document.getElementById("logEmptyNote");
    var clearLogBtn = document.getElementById("clearLogBtn");
    var clearLogConfirm = document.getElementById("clearLogConfirm");
    var confirmClearLog = document.getElementById("confirmClearLog");
    var cancelClearLog = document.getElementById("cancelClearLog");

    var presetButtons = document.querySelectorAll("[data-preset]");
    var modeButtons = document.querySelectorAll("[data-mode]");

    renderDialTicks(ticksEl, 180, 180, 165, 160, 154);

    /* Apply query param preset if provided */
    var params = new URLSearchParams(window.location.search);
    var urlPreset = params.get("preset");
    if (urlPreset && (PRESETS[urlPreset] || urlPreset === "custom")) {
      state.preset = urlPreset;
      saveState(state);
    }

    function getActiveConfig() {
      if (state.preset === "custom") {
        return state.custom;
      }
      return PRESETS[state.preset] || PRESETS.classic;
    }

    /* Timer Runtime State */
    var currentMode = "focus"; /* "focus" | "short" | "long" */
    var currentRound = 1;
    var isRunning = false;
    var isComplete = false;
    var totalMs = getActiveConfig().focus * 60 * 1000;
    var remainingMs = totalMs;
    var endTime = 0;
    var rafHandle = 0;
    var baseTitle = document.title;

    /* Web Audio API Engine (Chime + Ambient Soundscapes) */
    var audioCtx = null;
    var ambientSource = null;
    var ambientGain = null;
    var currentSound = "off";

    function ensureAudioCtx() {
      if (!audioCtx) {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume();
      }
      return audioCtx;
    }

    function playChime() {
      if (!state.chimeOn) return;
      var ctx = ensureAudioCtx();
      if (!ctx) return;

      var now = ctx.currentTime;
      var freqs = [523.25, 659.25, 1046.5];
      freqs.forEach(function (freq, idx) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = idx === 0 ? "sine" : "triangle";
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(idx === 0 ? 0.14 : 0.05, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2 - idx * 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.04);
        osc.stop(now + 2.3);
      });
    }

    function stopAmbient() {
      if (ambientSource) {
        try {
          ambientSource.stop();
        } catch (e) {
          /* ignore */
        }
        try {
          ambientSource.disconnect();
        } catch (e) {
          /* ignore */
        }
        ambientSource = null;
      }
      if (ambientGain) {
        try {
          ambientGain.disconnect();
        } catch (e) {
          /* ignore */
        }
        ambientGain = null;
      }
    }

    function startAmbient(kind) {
      stopAmbient();
      currentSound = kind;
      soundButtons.forEach(function (btn) {
        btn.classList.toggle("is-active", btn.getAttribute("data-sound") === kind);
      });
      if (kind === "off") return;

      var ctx = ensureAudioCtx();
      if (!ctx) return;

      var vol = (parseInt(soundVolume.value, 10) || 35) / 100;
      var master = ctx.createGain();
      master.gain.setValueAtTime(vol * 0.22, ctx.currentTime);
      master.connect(ctx.destination);
      ambientGain = master;

      if (kind === "hum") {
        var osc = ctx.createOscillator();
        var lfo = ctx.createOscillator();
        var lfoGain = ctx.createGain();
        var filter = ctx.createBiquadFilter();
        osc.type = "sine";
        osc.frequency.setValueAtTime(110, ctx.currentTime);
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(240, ctx.currentTime);
        lfo.frequency.setValueAtTime(0.18, ctx.currentTime);
        lfoGain.gain.setValueAtTime(8, ctx.currentTime);
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        osc.connect(filter);
        filter.connect(master);
        osc.start();
        lfo.start();
        ambientSource = {
          stop: function () {
            osc.stop();
            lfo.stop();
          },
          disconnect: function () {
            osc.disconnect();
            lfo.disconnect();
            filter.disconnect();
          }
        };
      } else {
        /* Generated noise buffer for Soft Rain or Library Hush */
        var bufferSize = ctx.sampleRate * 3;
        var buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        var data = buffer.getChannelData(0);
        var lastOut = 0;
        for (var i = 0; i < bufferSize; i++) {
          var white = Math.random() * 2 - 1;
          if (kind === "hush") {
            /* Warm brown-style hush */
            data[i] = (lastOut + 0.02 * white) / 1.02;
            lastOut = data[i];
            data[i] *= 2.2;
          } else {
            /* Filtered rain texture */
            data[i] = (lastOut + 0.08 * white) / 1.08;
            lastOut = data[i];
            data[i] *= 1.4;
          }
        }
        var noise = ctx.createBufferSource();
        noise.buffer = buffer;
        noise.loop = true;

        var biquad = ctx.createBiquadFilter();
        biquad.type = kind === "rain" ? "bandpass" : "lowpass";
        biquad.frequency.setValueAtTime(kind === "rain" ? 900 : 380, ctx.currentTime);
        biquad.Q.setValueAtTime(kind === "rain" ? 0.45 : 0.7, ctx.currentTime);

        noise.connect(biquad);
        biquad.connect(master);
        noise.start();
        ambientSource = noise;
      }
    }

    /* Mode Theme Accent Sync */
    function applyModeAccent(mode) {
      var root = document.documentElement.style;
      if (mode === "short") {
        root.setProperty("--mode-accent", "var(--accent-short)");
        root.setProperty("--mode-accent-hover", "var(--accent-short-hover)");
        root.setProperty("--mode-accent-soft", "var(--accent-short-soft)");
      } else if (mode === "long") {
        root.setProperty("--mode-accent", "var(--accent-long)");
        root.setProperty("--mode-accent-hover", "var(--accent-long-hover)");
        root.setProperty("--mode-accent-soft", "var(--accent-long-soft)");
      } else {
        root.setProperty("--mode-accent", "var(--accent-focus)");
        root.setProperty("--mode-accent-hover", "var(--accent-focus-hover)");
        root.setProperty("--mode-accent-soft", "var(--accent-focus-soft)");
      }
    }

    function modeLabel(mode) {
      if (mode === "short") return "Short break";
      if (mode === "long") return "Long break";
      return "Focus";
    }

    function modeMinutes(mode) {
      var cfg = getActiveConfig();
      if (mode === "short") return cfg.short;
      if (mode === "long") return cfg.long;
      return cfg.focus;
    }

    function formatEta() {
      var target = new Date(Date.now() + remainingMs);
      var hh = String(target.getHours()).padStart(2, "0");
      var mm = String(target.getMinutes()).padStart(2, "0");
      return "Ends at " + hh + ":" + mm;
    }

    function showNotice(message) {
      phaseNoticeText.textContent = message;
      phaseNotice.hidden = false;
    }

    function updateActiveTaskBanner() {
      var found = state.tasks.find(function (t) {
        return t.id === state.activeTaskId;
      });
      activeTaskEl.textContent = found ? found.title : "No task pinned yet";
    }

    function renderRounds() {
      var totalRounds = getActiveConfig().rounds;
      roundSummary.textContent = "Round " + currentRound + " of " + totalRounds;
      setHint.textContent = "Long break after " + totalRounds + " focus blocks";
      roundBars.innerHTML = "";
      for (var i = 1; i <= totalRounds; i++) {
        var bar = document.createElement("span");
        bar.className = "round-bar";
        if (i < currentRound) {
          bar.classList.add("is-done");
        } else if (i === currentRound && currentMode === "focus") {
          bar.classList.add("is-current");
        } else if (i === currentRound && (currentMode === "short" || currentMode === "long")) {
          bar.classList.add("is-done");
        }
        roundBars.appendChild(bar);
      }
    }

    function drawTimer() {
      var ratio = totalMs > 0 ? remainingMs / totalMs : 0;
      updateRingVisual(progressEl, beadEl, 180, 180, 138, ratio);

      var clockStr = formatClock(remainingMs / 1000);
      displayEl.textContent = clockStr;

      if (isComplete) {
        stateTextEl.textContent = "Session complete";
        etaEl.textContent = "Ready for next phase";
        document.title = "Complete · " + baseTitle;
      } else if (isRunning) {
        stateTextEl.textContent =
          currentMode === "focus"
            ? "In focus"
            : currentMode === "short"
              ? "Short break"
              : "Long break";
        etaEl.textContent = formatEta();
        document.title = clockStr + " · " + modeLabel(currentMode) + " — Stilldesk";
      } else if (remainingMs < totalMs) {
        stateTextEl.textContent = "Paused";
        etaEl.textContent = "Resume when ready";
        document.title = clockStr + " (Paused) — Stilldesk";
      } else {
        stateTextEl.textContent =
          currentMode === "focus"
            ? "Ready to focus"
            : currentMode === "short"
              ? "Ready for short break"
              : "Ready for long break";
        etaEl.textContent = "Ends " + modeMinutes(currentMode) + " min after start";
        document.title = baseTitle;
      }

      startPauseBtn.textContent = isRunning
        ? "Pause"
        : remainingMs < totalMs && remainingMs > 0
          ? "Resume"
          : "Start";

      if (breathRing) {
        breathRing.classList.toggle("ring-pulse-active", isRunning);
      }
    }

    function recordCompletedFocusBlock() {
      var mins = modeMinutes("focus");
      var activeTask = state.tasks.find(function (t) {
        return t.id === state.activeTaskId;
      });
      if (activeTask) {
        activeTask.doneCount = (activeTask.doneCount || 0) + 1;
      }
      var now = new Date();
      var hh = String(now.getHours()).padStart(2, "0");
      var mm = String(now.getMinutes()).padStart(2, "0");
      state.logs.unshift({
        id: "log_" + Date.now(),
        dateKey: getTodayKey(),
        time: hh + ":" + mm,
        minutes: mins,
        task: activeTask ? activeTask.title : "Unassigned focus block"
      });
      saveState(state);
      renderTasks();
      renderLogs();
    }

    function advancePhase(logFocusCompletion) {
      stopRunning();
      var cfg = getActiveConfig();

      if (currentMode === "focus") {
        if (logFocusCompletion) {
          recordCompletedFocusBlock();
        }
        if (currentRound >= cfg.rounds) {
          setMode("long", false);
          showNotice("Full set complete. Take a calm " + cfg.long + "-minute long break.");
        } else {
          setMode("short", false);
          showNotice("Focus block logged. Enjoy a " + cfg.short + "-minute short break.");
        }
      } else {
        if (currentMode === "long") {
          currentRound = 1;
        } else {
          currentRound = Math.min(cfg.rounds, currentRound + 1);
        }
        setMode("focus", false);
        showNotice("Break finished. Ready for Round " + currentRound + " of " + cfg.rounds + ".");
      }
    }

    function stopRunning() {
      isRunning = false;
      window.cancelAnimationFrame(rafHandle);
    }

    function tickFrame() {
      if (!isRunning) return;
      remainingMs = Math.max(0, endTime - Date.now());
      drawTimer();
      if (remainingMs <= 0) {
        stopRunning();
        isComplete = true;
        playChime();
        advancePhase(true);
        return;
      }
      rafHandle = window.requestAnimationFrame(tickFrame);
    }

    function toggleStartPause() {
      phaseNotice.hidden = true;
      if (isRunning) {
        remainingMs = Math.max(0, endTime - Date.now());
        stopRunning();
        drawTimer();
      } else {
        if (remainingMs <= 0) {
          remainingMs = totalMs;
        }
        isComplete = false;
        isRunning = true;
        endTime = Date.now() + remainingMs;
        tickFrame();
      }
    }

    function resetPhase() {
      stopRunning();
      isComplete = false;
      totalMs = modeMinutes(currentMode) * 60 * 1000;
      remainingMs = totalMs;
      phaseNotice.hidden = true;
      drawTimer();
    }

    function setMode(mode, hideNotice) {
      stopRunning();
      currentMode = mode;
      isComplete = false;
      applyModeAccent(mode);
      modeButtons.forEach(function (btn) {
        var active = btn.getAttribute("data-mode") === mode;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
      });
      totalMs = modeMinutes(mode) * 60 * 1000;
      remainingMs = totalMs;
      if (hideNotice !== false) {
        phaseNotice.hidden = true;
      }
      renderRounds();
      drawTimer();
    }

    function syncPresetUI() {
      presetButtons.forEach(function (btn) {
        btn.classList.toggle("is-active", btn.getAttribute("data-preset") === state.preset);
      });
      customDrawer.hidden = state.preset !== "custom";
      customFocus.value = state.custom.focus;
      customShort.value = state.custom.short;
      customLong.value = state.custom.long;
      customRounds.value = state.custom.rounds;
      updateCustomLabels();
    }

    function updateCustomLabels() {
      customFocusVal.textContent = customFocus.value + " min";
      customShortVal.textContent = customShort.value + " min";
      customLongVal.textContent = customLong.value + " min";
      customRoundsVal.textContent = customRounds.value + " rounds";
    }

    /* Tasks Renderer */
    function renderTasks() {
      taskList.innerHTML = "";
      var openCount = 0;

      state.tasks.forEach(function (task) {
        if (!task.completed) openCount += 1;

        var li = document.createElement("li");
        li.className = "task-item";
        if (task.completed) li.classList.add("is-done");
        if (task.id === state.activeTaskId) li.classList.add("is-selected");

        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "task-item__check";
        cb.checked = !!task.completed;
        cb.setAttribute("aria-label", "Mark " + task.title + " complete");
        cb.addEventListener("change", function () {
          task.completed = cb.checked;
          saveState(state);
          renderTasks();
        });

        var titleBtn = document.createElement("button");
        titleBtn.type = "button";
        titleBtn.className = "task-item__btn";
        titleBtn.textContent = task.title;
        titleBtn.title = "Pin task inside timer ring";
        titleBtn.addEventListener("click", function () {
          state.activeTaskId = state.activeTaskId === task.id ? null : task.id;
          saveState(state);
          updateActiveTaskBanner();
          renderTasks();
        });

        var count = document.createElement("span");
        count.className = "task-item__count tabular";
        count.textContent = (task.doneCount || 0) + "/" + (task.estimate || 1);

        var del = document.createElement("button");
        del.type = "button";
        del.className = "task-item__del";
        del.textContent = "×";
        del.setAttribute("aria-label", "Delete " + task.title);
        del.addEventListener("click", function () {
          state.tasks = state.tasks.filter(function (t) {
            return t.id !== task.id;
          });
          if (state.activeTaskId === task.id) state.activeTaskId = null;
          saveState(state);
          updateActiveTaskBanner();
          renderTasks();
        });

        li.appendChild(cb);
        li.appendChild(titleBtn);
        li.appendChild(count);
        li.appendChild(del);
        taskList.appendChild(li);
      });

      taskRemainingCount.textContent = openCount + " open";
      taskEmptyNote.hidden = state.tasks.length > 0;
    }

    /* Logs Renderer */
    function renderLogs() {
      var todayKey = getTodayKey();
      var todayLogs = state.logs.filter(function (entry) {
        return entry.dateKey === todayKey;
      });
      var totalMins = todayLogs.reduce(function (sum, e) {
        return sum + (e.minutes || 0);
      }, 0);

      statBlocks.textContent = String(todayLogs.length);
      statMinutes.textContent = String(totalMins);
      statStreak.textContent = computeStreak(state.logs) + "d";

      logList.innerHTML = "";
      todayLogs.slice(0, 12).forEach(function (entry) {
        var li = document.createElement("li");
        li.className = "log-item";

        var nameSpan = document.createElement("span");
        nameSpan.className = "log-item__task";
        nameSpan.textContent = entry.task;

        var timeSpan = document.createElement("span");
        timeSpan.className = "log-item__time tabular";
        timeSpan.textContent = entry.minutes + "m · " + entry.time;

        li.appendChild(nameSpan);
        li.appendChild(timeSpan);
        logList.appendChild(li);
      });

      logEmptyNote.hidden = todayLogs.length > 0;
    }

    /* Wire Events */
    startPauseBtn.addEventListener("click", toggleStartPause);
    resetBtn.addEventListener("click", resetPhase);
    skipBtn.addEventListener("click", function () {
      advancePhase(false);
    });
    addMinuteBtn.addEventListener("click", function () {
      totalMs += 60 * 1000;
      remainingMs += 60 * 1000;
      if (isRunning) endTime += 60 * 1000;
      drawTimer();
    });

    dismissNoticeBtn.addEventListener("click", function () {
      phaseNotice.hidden = true;
    });

    presetButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nextPreset = btn.getAttribute("data-preset");
        state.preset = nextPreset;
        saveState(state);
        syncPresetUI();
        if (nextPreset !== "custom") {
          currentRound = 1;
          setMode("focus");
        }
      });
    });

    [customFocus, customShort, customLong, customRounds].forEach(function (input) {
      input.addEventListener("input", updateCustomLabels);
    });

    applyCustomBtn.addEventListener("click", function () {
      state.custom = {
        focus: parseInt(customFocus.value, 10) || 25,
        short: parseInt(customShort.value, 10) || 5,
        long: parseInt(customLong.value, 10) || 15,
        rounds: parseInt(customRounds.value, 10) || 4
      };
      state.preset = "custom";
      saveState(state);
      currentRound = 1;
      setMode("focus");
      showNotice(
        "Custom cycle applied: " +
          state.custom.focus +
          "m focus / " +
          state.custom.short +
          "m break."
      );
    });

    modeButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        setMode(btn.getAttribute("data-mode"));
      });
    });

    function syncChimeBtn() {
      chimeToggle.textContent = state.chimeOn ? "Chime: On" : "Chime: Off";
      chimeToggle.setAttribute("aria-pressed", state.chimeOn ? "true" : "false");
    }

    chimeToggle.addEventListener("click", function () {
      state.chimeOn = !state.chimeOn;
      saveState(state);
      syncChimeBtn();
    });

    testChimeBtn.addEventListener("click", function () {
      var prev = state.chimeOn;
      state.chimeOn = true;
      playChime();
      state.chimeOn = prev;
    });

    zenToggle.addEventListener("click", function () {
      var zen = document.body.classList.toggle("is-zen");
      zenToggle.textContent = zen ? "Exit Zen" : "Zen View";
      zenToggle.setAttribute("aria-pressed", zen ? "true" : "false");
    });

    soundButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        startAmbient(btn.getAttribute("data-sound"));
      });
    });

    soundVolume.addEventListener("input", function () {
      var val = parseInt(soundVolume.value, 10) || 0;
      soundVolumeVal.textContent = val + "%";
      if (ambientGain && audioCtx) {
        ambientGain.gain.setTargetAtTime((val / 100) * 0.22, audioCtx.currentTime, 0.08);
      }
    });

    taskForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var title = taskInput.value.trim();
      if (!title) return;
      var est = Math.max(1, Math.min(12, parseInt(taskEstimate.value, 10) || 1));
      var newTask = {
        id: "t_" + Date.now(),
        title: title,
        estimate: est,
        doneCount: 0,
        completed: false
      };
      state.tasks.unshift(newTask);
      if (!state.activeTaskId) state.activeTaskId = newTask.id;
      taskInput.value = "";
      taskEstimate.value = "1";
      saveState(state);
      updateActiveTaskBanner();
      renderTasks();
    });

    clearLogBtn.addEventListener("click", function () {
      clearLogConfirm.hidden = false;
    });

    cancelClearLog.addEventListener("click", function () {
      clearLogConfirm.hidden = true;
    });

    confirmClearLog.addEventListener("click", function () {
      var todayKey = getTodayKey();
      state.logs = state.logs.filter(function (entry) {
        return entry.dateKey !== todayKey;
      });
      saveState(state);
      clearLogConfirm.hidden = true;
      renderLogs();
    });

    /* Keyboard Shortcuts */
    document.addEventListener("keydown", function (e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      if (e.code === "Space") {
        e.preventDefault();
        toggleStartPause();
      } else if (e.key === "r" || e.key === "R") {
        resetPhase();
      } else if (e.key === "s" || e.key === "S") {
        advancePhase(false);
      } else if (e.key === "m" || e.key === "M") {
        state.chimeOn = !state.chimeOn;
        saveState(state);
        syncChimeBtn();
      } else if (e.key === "z" || e.key === "Z") {
        var zen = document.body.classList.toggle("is-zen");
        zenToggle.textContent = zen ? "Exit Zen" : "Zen View";
        zenToggle.setAttribute("aria-pressed", zen ? "true" : "false");
      }
    });

    window.addEventListener("beforeunload", function () {
      stopAmbient();
    });

    /* Initial Render */
    syncPresetUI();
    syncChimeBtn();
    applyModeAccent("focus");
    updateActiveTaskBanner();
    renderRounds();
    renderTasks();
    renderLogs();
    drawTimer();
  }

  /* ==========================================================================
     SCIENCE PAGE (science.html)
     ========================================================================== */
  function initSciencePage() {
    /* 1. Attention Residue Slider */
    var switchSlider = document.getElementById("switchSlider");
    var switchVal = document.getElementById("switchVal");
    var switchRateLabel = document.getElementById("switchRateLabel");
    var focusBar = document.getElementById("residueFocusBar");
    var lossBar = document.getElementById("residueLossBar");
    var resDeepMin = document.getElementById("resDeepMin");
    var resLostMin = document.getElementById("resLostMin");
    var resPct = document.getElementById("resPct");

    function updateResidue() {
      var n = parseInt(switchSlider.value, 10) || 0;
      var lost = Math.min(60, n * 4);
      var focused = Math.max(0, 60 - lost);
      var pct = Math.round((focused / 60) * 100);
      var totalW = 520;
      var fW = Math.round((focused / 60) * totalW);

      switchVal.textContent = String(n);
      switchRateLabel.textContent = n + (n === 1 ? " interruption / hour" : " interruptions / hour");
      focusBar.setAttribute("width", String(fW));
      lossBar.setAttribute("x", String(fW));
      lossBar.setAttribute("width", String(totalW - fW));
      resDeepMin.textContent = focused + " min";
      resLostMin.textContent = lost + " min";
      resPct.textContent = pct + "%";
    }

    if (switchSlider) {
      switchSlider.addEventListener("input", updateResidue);
      updateResidue();
    }

    /* 2. Ultradian Alertness Curve Comparator */
    var curveButtons = document.querySelectorAll("[data-curve]");
    var curvePath = document.getElementById("curvePath");
    var curveBands = document.getElementById("curveBands");
    var curveNote = document.getElementById("curveNote");

    var curves = {
      pomodoro: {
        color: "var(--accent-focus)",
        note: "Three 25-minute blocks paired with 5-minute pauses sustain steady alertness while preventing eye and posture fatigue.",
        /* X range 42..520 represents 0..90m */
        path: "M 42 58 C 75 40, 128 42, 175 74 C 185 80, 195 52, 201 50 C 234 38, 286 44, 334 78 C 344 86, 353 56, 360 54 C 392 44, 444 50, 493 84 C 503 88, 513 62, 520 60",
        bands: [
          { x: 175, w: 26 },
          { x: 334, w: 26 },
          { x: 493, w: 27 }
        ]
      },
      deep: {
        color: "var(--accent-short)",
        note: "Two 45-minute problem-solving blocks fit well for math proofs or coding labs where deep context takes longer to load.",
        path: "M 42 62 C 92 34, 196 36, 281 92 C 296 96, 318 52, 334 48 C 386 38, 464 52, 520 96",
        bands: [{ x: 281, w: 53 }]
      },
      cram: {
        color: "var(--accent-long)",
        note: "Working 90 minutes straight often shows strong initial output followed by steep cognitive drift and higher error rates after minute 45.",
        path: "M 42 54 C 102 38, 175 46, 250 86 C 325 126, 418 158, 520 170",
        bands: []
      }
    };

    function renderCurve(key) {
      var data = curves[key];
      if (!data || !curvePath) return;
      var ns = "http://www.w3.org/2000/svg";
      curvePath.setAttribute("d", data.path);
      curvePath.setAttribute("stroke", data.color);
      curveNote.textContent = data.note;

      curveBands.innerHTML = "";
      data.bands.forEach(function (b) {
        var rect = document.createElementNS(ns, "rect");
        rect.setAttribute("x", String(b.x));
        rect.setAttribute("y", "30");
        rect.setAttribute("width", String(b.w));
        rect.setAttribute("height", "150");
        rect.setAttribute("fill", "var(--mode-accent-soft)");
        rect.setAttribute("opacity", "0.75");
        curveBands.appendChild(rect);
      });

      curveButtons.forEach(function (btn) {
        btn.classList.toggle("is-active", btn.getAttribute("data-curve") === key);
      });
    }

    curveButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        renderCurve(btn.getAttribute("data-curve"));
      });
    });

    if (curvePath) renderCurve("pomodoro");

    /* 3. Persistent Desk Readiness Checklist */
    var checkboxes = document.querySelectorAll("[data-check-id]");
    var readinessSummary = document.getElementById("readinessSummary");

    function updateReadiness() {
      var ready = 0;
      checkboxes.forEach(function (cb) {
        if (cb.checked) ready += 1;
      });
      if (readinessSummary) {
        readinessSummary.textContent = ready + " of " + checkboxes.length + " ready";
      }
    }

    checkboxes.forEach(function (cb) {
      var id = cb.getAttribute("data-check-id");
      cb.checked = !!state.readiness[id];
      cb.addEventListener("change", function () {
        state.readiness[id] = cb.checked;
        saveState(state);
        updateReadiness();
      });
    });
    updateReadiness();
  }

  /* ==========================================================================
     ABOUT PAGE (about.html)
     ========================================================================== */
  function initAboutPage() {
    var taskCount = document.getElementById("aboutTaskCount");
    var logCount = document.getElementById("aboutLogCount");
    var totalMinsEl = document.getElementById("aboutTotalMins");
    var exportBtn = document.getElementById("exportDataBtn");
    var wipeBtn = document.getElementById("wipeDataBtn");
    var wipeConfirmBox = document.getElementById("wipeConfirmBox");
    var confirmWipeBtn = document.getElementById("confirmWipeBtn");
    var cancelWipeBtn = document.getElementById("cancelWipeBtn");
    var statusNote = document.getElementById("dataStatusNote");

    function refreshStats() {
      var totalMins = state.logs.reduce(function (sum, entry) {
        return sum + (entry.minutes || 0);
      }, 0);
      if (taskCount) taskCount.textContent = String(state.tasks.length);
      if (logCount) logCount.textContent = String(state.logs.length);
      if (totalMinsEl) totalMinsEl.textContent = String(totalMins);
    }

    refreshStats();

    if (exportBtn) {
      exportBtn.addEventListener("click", function () {
        var blob = new Blob([JSON.stringify(state, null, 2)], {
          type: "application/json"
        });
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = "stilldesk-study-data-" + getTodayKey() + ".json";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        statusNote.textContent = "Backup exported as JSON.";
      });
    }

    if (wipeBtn) {
      wipeBtn.addEventListener("click", function () {
        wipeConfirmBox.hidden = false;
      });
    }

    if (cancelWipeBtn) {
      cancelWipeBtn.addEventListener("click", function () {
        wipeConfirmBox.hidden = true;
      });
    }

    if (confirmWipeBtn) {
      confirmWipeBtn.addEventListener("click", function () {
        state = defaultState();
        saveState(state);
        applyTheme(state.theme);
        wipeConfirmBox.hidden = true;
        refreshStats();
        statusNote.textContent = "All local Stilldesk data has been cleared.";
      });
    }
  }

  /* ---------- Bootstrap ---------- */
  document.addEventListener("DOMContentLoaded", function () {
    initThemeAndNav();
    var page = document.body.getAttribute("data-page");
    if (page === "home") initHomePage();
    else if (page === "timer") initTimerPage();
    else if (page === "science") initSciencePage();
    else if (page === "about") initAboutPage();
  });
})();
