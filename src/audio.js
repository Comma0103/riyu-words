let stopAudio;
let context;
const missingAudio = new Set();
const prefsKey = 'jp_speech_prefs_v1';

export function loadSpeechPrefs(storage) {
  try {
    const saved = JSON.parse((storage ?? globalThis.localStorage).getItem(prefsKey));
    return {
      humanWordAudio: saved?.humanWordAudio !== false,
      voiceName: typeof saved?.voiceName === 'string' ? saved.voiceName : ''
    };
  } catch {
    return { humanWordAudio: true, voiceName: '' };
  }
}

export function saveSpeechPrefs({ humanWordAudio, voiceName }, storage = globalThis.localStorage) {
  storage.setItem(prefsKey, JSON.stringify({ humanWordAudio, voiceName }));
}

export function humanWordAudioUrl(word) {
  // 全角波浪号经 NFKC 会变成 ~。词中间的空白要保留，避免把短语拼成一个词。
  const clean = text => (text || '').normalize('NFKC').replace(/^[〜~\s]+|[〜~\s]+$/gu, '');
  let kanji = clean(word.kanji);
  let kana = clean(word.kana);
  for (const text of [kanji, kana]) {
    if (!/[\p{sc=Han}ぁ-ゖァ-ヶ]/u.test(text) || /[\s\p{P}\p{S}]/u.test(text)) return '';
  }
  if (/^[ぁ-ゖァ-ヶ]$/u.test(kanji)) return '';

  const suru = ['动3', '动词'].includes(word.pos) || word.pos?.includes('サ变');
  if (suru && [kanji, kana].every(text => text.length > 2 && text.endsWith('する'))) {
    kanji = kanji.slice(0, -2);
    kana = kana.slice(0, -2);
  }
  if (/^[ァ-ヶー]+$/u.test(kanji)) kana = kanji;
  const query = new URLSearchParams({ kanji, kana });
  return 'https://assets.languagepod101.com/dictionary/japanese/audiomp3.php?' + query;
}

function isJapaneseVoice(voice) {
  return /^ja(?:[-_]|$)/i.test(voice.lang) && !/Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley/i.test(voice.name);
}

export function listJapaneseVoices(speech = globalThis.speechSynthesis) {
  return (speech?.getVoices?.() || []).filter(isJapaneseVoice);
}

export function pickJapaneseVoice(voices, preferredName = '') {
  const available = voices.filter(isJapaneseVoice);
  const selected = preferredName && available.find(voice => voice.name === preferredName);
  if (selected) return selected;

  for (const names of [
    /Natural|Online|Neural/i,
    /Premium|Enhanced|Siri/i,
    /Google/i,
    /Kyoko|O-Ren|Otoya|Nanami|Keita|Haruka|Sayaka|Ichiro|Ayumi/i
  ]) {
    const voice = available.find(v => names.test(v.name));
    if (voice) return voice;
  }
  return available[0];
}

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

export function speak(text, { audioUrl = '', rate = 1.0, word = null } = {}) {
  stopAudio?.();
  const speech = globalThis.speechSynthesis;
  speech?.cancel?.();
  const prefs = loadSpeechPrefs();

  function readAloud() {
    if (!speech || !globalThis.SpeechSynthesisUtterance) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.rate = rate;

    const voice = pickJapaneseVoice(speech.getVoices?.() || [], prefs.voiceName);
    if (voice) utterance.voice = voice;
    speech.speak(utterance);
  }

  if (!globalThis.Audio) return readAloud();
  const probe = !audioUrl && word && prefs.humanWordAudio && globalThis.navigator?.onLine !== false;
  const url = probe ? humanWordAudioUrl(word) : audioUrl;
  if (!url || (probe && missingAudio.has(url))) return readAloud();

  return new Promise(ready => {
    let audio;
    let timer;

    function stop() {
      clearTimeout(timer);
      stopAudio = undefined;
      if (audio) {
        audio.onloadedmetadata = null;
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

    function play() {
      if (stopAudio !== stop) return;
      try {
        audio.playbackRate = rate;
        audio.play()?.catch(fallback);
      } catch {
        fallback();
      }
    }

    stopAudio = stop;
    try {
      audio = new Audio(url);
      audio.onplaying = () => {
        clearTimeout(timer);
        ready();
      };
      audio.onerror = fallback;
      audio.onended = stop;
      timer = setTimeout(fallback, 2500);
      if (!probe) return play();

      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        if (stopAudio !== stop) return;
        audio.onloadedmetadata = null;
        const { duration } = audio;
        // 缺词时服务也返回音频，是约 5.69 秒的英文提示。
        if (!Number.isFinite(duration) || duration > 4.5 || Math.abs(duration - 5.6947) < 0.15) {
          missingAudio.add(url);
          fallback();
        } else play();
      };
    } catch {
      fallback();
    }
  });
}
