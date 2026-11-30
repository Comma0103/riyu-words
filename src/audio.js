let currentAudio = null;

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
