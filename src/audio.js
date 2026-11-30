let currentAudio = null;
let context;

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
  currentAudio?.pause();
  currentAudio = null;
  const speech = globalThis.speechSynthesis;
  speech?.cancel();

  function readAloud() {
    if (!speech || !globalThis.SpeechSynthesisUtterance) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.rate = rate;
    speech.speak(utterance);
  }

  if (!audioUrl || !globalThis.Audio) {
    readAloud();
    return;
  }

  try {
    const audio = new Audio(audioUrl);
    currentAudio = audio;
    audio.playbackRate = rate;
    const onFailure = () => {
      if (currentAudio !== audio) return;
      currentAudio = null;
      readAloud();
    };
    audio.onerror = onFailure;
    audio.play()?.catch(onFailure);
  } catch {
    currentAudio = null;
    readAloud();
  }
}
