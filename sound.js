// Alle Standardtöne werden im Browser erzeugt. Eigene Dateien kommen über media.js dazu.
(function () {
  let ctx, sfx = null, synth = null, timer = null, step = 0, next = 0;
  let wanted = localStorage.music !== 'off';
  let muted = localStorage.muted === 'on'; // alle Töne aus
  let volume = Number(localStorage.volume || 30) / 100;
  let fxVolume = Number(localStorage.fxVolume || 50) / 100; // Würfel, Hüpfer, Gong
  let track = null;                        // eigene Musik
  let bell = null, bellStart = 0;          // eigener Gong

  const ready = () => ctx && ctx.state === 'running' && !muted;

  // Browser erlauben Ton erst nach einem Klick oder Tastendruck
  function unlock() {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (!sfx) {
      sfx = ctx.createGain(); // gemeinsamer Regler für alle Effekte
      sfx.gain.value = fxVolume;
      sfx.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    update();
  }

  function tone(out, freq, at, length, level, type) {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length);
  }

  // Standardmusik: eigene kleine Schleife über C - Am - F - G
  const CHORDS = [[261.6, 329.6, 392], [220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7]];
  const PATTERN = [0, 1, 2, 1, 0, 2, 1, 2];
  function schedule() {
    while (next < ctx.currentTime + 1.5) {
      const chord = CHORDS[Math.floor(step / 8) % 4];
      tone(synth, chord[PATTERN[step % 8]] * 2, next, .42, .15, 'triangle');
      if (step % 4 === 0) tone(synth, chord[0] / 2, next, 1.05, .25, 'sine');
      step++;
      next += .3;
    }
  }
  function stopSynth() {
    if (!synth) return;
    clearInterval(timer);
    synth.disconnect();
    synth = null;
  }

  // entscheidet, was gerade laufen soll
  function update() {
    const play = wanted && !muted && !!ctx;
    if (track) {
      stopSynth();
      if (play) track.play().catch(() => {});
      else track.pause();
    } else if (!play) stopSynth();
    else if (!synth) {
      synth = ctx.createGain();
      synth.gain.value = volume;
      synth.connect(ctx.destination);
      next = ctx.currentTime + .1;
      schedule();
      timer = setInterval(schedule, 300);
    }
  }

  function setMusic(url) {
    if ((track ? track.src : null) === url) return;
    if (track) track.pause();
    track = url ? new Audio(url) : null;
    if (track) {
      track.loop = true;
      track.volume = volume;
    }
    update();
  }

  async function setGong(url) {
    if ((bell ? bell.src : null) === url) return;
    bell = url ? new Audio(url) : null;
    bellStart = 0;
    if (!bell) return;
    bell.preload = 'auto';
    const current = bell;
    // Stille am Anfang der Datei überspringen
    const decoder = new OfflineAudioContext(1, 44100, 44100);
    const audio = await decoder.decodeAudioData(await (await fetch(url)).arrayBuffer());
    const samples = audio.getChannelData(0);
    let peak = 0;
    for (const s of samples) peak = Math.max(peak, Math.abs(s));
    const first = samples.findIndex((s) => Math.abs(s) > peak * .1);
    if (current === bell) bellStart = Math.max(0, first / audio.sampleRate - .01);
  }

  function gong() {
    if (muted) return;
    if (bell) {
      bell.volume = fxVolume;
      bell.currentTime = bellStart;
      bell.play().catch(() => {});
    } else if (ready()) {
      [[98, .35], [147, .2], [233, .14], [311, .08]].forEach(([freq, level]) => tone(sfx, freq, ctx.currentTime, 2, level, 'sine'));
    }
  }

  // Würfel: kurze, dumpfe Klacker, die langsamer werden
  function dice() {
    if (!ready()) return;
    [0, .07, .15, .24, .35, .48, .66].forEach((delay, i) => {
      const at = ctx.currentTime + delay;
      const size = Math.floor(ctx.sampleRate * .045);
      const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let n = 0; n < size; n++) data[n] = (Math.random() * 2 - 1) * Math.pow(1 - n / size, 3);
      const noise = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      noise.buffer = buffer;
      filter.type = 'bandpass';
      filter.frequency.value = 1400 + Math.random() * 1400;
      gain.gain.value = i === 6 ? 1.1 : .7;
      noise.connect(filter).connect(gain).connect(sfx);
      noise.start(at);
    });
  }

  // leiser Tipper bei jedem Hüpfer
  function tap() {
    if (!ready()) return;
    tone(sfx, 420, ctx.currentTime, .1, .18, 'sine');
  }

  const all = document.getElementById('allSound');
  const button = document.getElementById('speaker');
  const slider = document.getElementById('volume');
  function show() {
    all.textContent = muted ? '🔕' : '🔔';
    all.title = muted ? 'Alle Töne einschalten' : 'Alle Töne ausschalten';
    all.setAttribute('aria-label', all.title);
    button.textContent = wanted ? '🔊' : '🔇';
    button.title = wanted ? 'Musik ausschalten' : 'Musik einschalten';
    button.setAttribute('aria-label', button.title);
  }
  all.onclick = () => {
    muted = !muted;
    localStorage.muted = muted ? 'on' : 'off';
    if (muted && bell) bell.pause();
    unlock();
    show();
  };
  button.onclick = () => {
    wanted = !wanted;
    localStorage.music = wanted ? 'on' : 'off';
    unlock();
    show();
  };
  slider.value = volume * 100;
  slider.oninput = () => {
    volume = slider.value / 100;
    localStorage.volume = slider.value;
    if (track) track.volume = volume;
    if (synth) synth.gain.value = volume;
  };
  const fxSlider = document.getElementById('fxVolume');
  fxSlider.value = fxVolume * 100;
  fxSlider.oninput = () => {
    fxVolume = fxSlider.value / 100;
    localStorage.fxVolume = fxSlider.value;
    if (sfx) sfx.gain.value = fxVolume;
    if (bell) bell.volume = fxVolume;
  };
  fxSlider.onchange = dice; // Hörprobe beim Loslassen
  const own = (e) => e.target === button || e.target === all;
  document.addEventListener('pointerdown', (e) => { if (!own(e)) unlock(); });
  document.addEventListener('keydown', (e) => { if (!own(e)) unlock(); });
  show();

  window.Sound = { dice, gong, tap, setMusic, setGong, get custom() { return { music: !!track, gong: !!bell, gongStart: bellStart }; } };
})();
