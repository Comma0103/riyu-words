let stopAudio;
let context;

export function spokenWord(word) {
  const spelling = word.kanji.replace(/[〜～]/g, '').trim();
  if (/[〜～]/.test(word.kanji) || /^\p{sc=Han}$/u.test(spelling)) {
    return word.kana.replace(/[〜～]/g, '').trim();
  }
  return spelling;
}

export function playCue(isCorrect, settings) {
  if (!settings.enableSound) return;
  try {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) return;
    context ??= new Audio();
    if (context.state === 'suspended') context.resume().catch(() => {});
    const notes = isCorrect ? [660, 880] : [220];
    notes.forEach((frequency, i) => {
      const tone = context.createOscillator();
      const volume = context.createGain();
      const start = context.currentTime + i * 0.11;
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0.001, start);
      volume.gain.exponentialRampToValueAtTime(0.07, start + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.13);
      tone.connect(volume).connect(context.destination);
      tone.start(start);
      tone.stop(start + 0.14);
    });
  } catch {
    // 浏览器未开放音频时仍可继续答题。
  }
}

export function speak(text, { audioUrl = '', rate = 1.0 } = {}) {
  stopAudio?.();
  const speech = globalThis.speechSynthesis;
  speech?.cancel();

  function readAloud() {
    if (!speech || !globalThis.SpeechSynthesisUtterance) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.rate = rate;

    const voices = (speech.getVoices?.() || []).filter(voice =>
      /^ja(?:[-_]|$)/i.test(voice.lang) && !/Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley/i.test(voice.name));
    const preferred = /Kyoko|O-Ren|Otoya|Siri|Google|Nanami|Haruka|Sayaka|Ichiro|Ayumi/i;
    const voice = voices.find(v => preferred.test(v.name)) || voices[0];
    if (voice) utterance.voice = voice;
    speech.speak(utterance);
  }

  if (!audioUrl || !globalThis.Audio) {
    readAloud();
    return;
  }

  return new Promise(ready => {
    let audio;
    let timer;
    function stop() {
      clearTimeout(timer);
      stopAudio = undefined;
      if (audio) {
        audio.onplaying = null;
        audio.onerror = null;
        audio.onended = null;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
      ready();
    }
    function fallback() {
      if (stopAudio !== stop) return;
      stop();
      readAloud();
    }
    stopAudio = stop;
    try {
      audio = new Audio(audioUrl);
      audio.playbackRate = rate;
      audio.onplaying = () => {
        clearTimeout(timer);
        ready();
      };
      audio.onerror = fallback;
      audio.onended = stop;
      timer = setTimeout(fallback, 2500);
      audio.play()?.catch(fallback);
    } catch {
      fallback();
    }
  });
}
