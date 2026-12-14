let active;
let context;
const missingAudio = new Set();
const audioCache = new Map();
const prefsKey = 'jp_speech_prefs_v1';

function speechPrefs(saved) {
  return {
    humanWordAudio: saved?.humanWordAudio !== false,
    audioSource: saved?.audioSource === 'jpod101' ? 'jpod101' : 'youdao',
    voiceName: typeof saved?.voiceName === 'string' ? saved.voiceName : ''
  };
}

export function loadSpeechPrefs(storage) {
  try {
    return speechPrefs(JSON.parse((storage ?? globalThis.localStorage).getItem(prefsKey)));
  } catch {
    return speechPrefs();
  }
}

export function saveSpeechPrefs(prefs, storage = globalThis.localStorage) {
  storage.setItem(prefsKey, JSON.stringify(speechPrefs(prefs)));
}

function cleanTerm(text) {
  // 全角波浪号经 NFKC 会变成 ~。保留词中的空白，避免把短语拼成一个词。
  const term = (text || '').normalize('NFKC').replace(/^[〜~\s]+|[〜~\s]+$/gu, '');
  if (!/[\p{sc=Han}ぁ-ゖァ-ヶ]/u.test(term) || /[\s\p{P}\p{S}]/u.test(term)) return '';
  return term;
}

function wordTerm(word) {
  const term = cleanTerm(word.kanji);
  return /^[ぁ-ゖァ-ヶ]$/u.test(term) ? '' : term;
}

export function youdaoWordAudioUrl(word) {
  const audio = wordTerm(word);
  if (!audio) return '';
  return 'https://dict.youdao.com/dictvoice?' + new URLSearchParams({ audio, le: 'jap' });
}

export function humanWordAudioUrl(word) {
  let kanji = wordTerm(word);
  let kana = cleanTerm(word.kana);
  if (!kanji || !kana) return '';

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
  try {
    return (speech?.getVoices?.() || []).filter(isJapaneseVoice);
  } catch {
    return [];
  }
}

// Chrome 首次查询常返回空列表，先让浏览器开始准备音色。
const pageSpeech = globalThis.speechSynthesis;
let voices = listJapaneseVoices(pageSpeech);
pageSpeech?.addEventListener?.('voiceschanged', () => {
  voices = listJapaneseVoices(pageSpeech);
});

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

function release(audio) {
  audio.onerror = null;
  audio.onloadedmetadata = null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

function trimCache() {
  if (audioCache.size <= 50) return;
  for (const [url, entry] of audioCache) {
    if (active?.audio === entry.audio) continue;
    audioCache.delete(url);
    release(entry.audio);
    break;
  }
}

function wordAudio(url, source) {
  if (!url || missingAudio.has(url)) return null;
  const cached = audioCache.get(url);
  if (cached) {
    audioCache.delete(url);
    audioCache.set(url, cached);
    return cached;
  }

  let audio;
  try {
    audio = new Audio(url);
    audio.preload = 'auto';
  } catch {
    return null;
  }
  const entry = { audio, ready: false };
  audioCache.set(url, entry);
  trimCache();

  function missing() {
    if (audioCache.get(url) !== entry) return;
    audioCache.delete(url);
    missingAudio.add(url);
    if (active?.audio === audio) active.fallback();
    release(audio);
  }

  // 这两个监听跟随缓存条目。切词或等待超时后，仍需检查下载结果。
  audio.onerror = missing;
  audio.onloadedmetadata = () => {
    if (audioCache.get(url) !== entry || entry.ready) return;
    audio.onloadedmetadata = null;
    // JapanesePod101 缺词时会返回约 5.6947 秒的英文提示音。
    if (source === 'jpod101' && (!Number.isFinite(audio.duration) || audio.duration > 4.5)) {
      missing();
      return;
    }
    entry.ready = true;
    if (active?.audio === audio) active.play();
  };
  return entry;
}

function dictionaryUrl(word, source) {
  return source === 'jpod101' ? humanWordAudioUrl(word) : youdaoWordAudioUrl(word);
}

function canUseDictionary(prefs) {
  return prefs.humanWordAudio && globalThis.navigator?.onLine !== false;
}

export function prefetchWordAudio(words) {
  if (!globalThis.Audio) return;
  const prefs = loadSpeechPrefs();
  if (!canUseDictionary(prefs)) return;
  const urls = new Set();
  for (const word of words) {
    if (word && !word.audioUrl) urls.add(dictionaryUrl(word, prefs.audioSource));
  }
  for (const url of urls) wordAudio(url, prefs.audioSource);
}

export function speak(text, { audioUrl = '', rate = 1.0, word = null } = {}) {
  active?.stop();
  const speech = globalThis.speechSynthesis;
  speech?.cancel?.();
  const prefs = loadSpeechPrefs();

  function readAloud() {
    if (!speech || !globalThis.SpeechSynthesisUtterance) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.rate = rate;
    const available = speech === pageSpeech && voices.length ? voices : listJapaneseVoices(speech);
    const voice = pickJapaneseVoice(available, prefs.voiceName);
    if (voice) utterance.voice = voice;
    speech.speak(utterance);
  }

  if (!globalThis.Audio) return readAloud();
  let entry;
  if (audioUrl) {
    try {
      entry = { audio: new Audio(audioUrl), ready: true };
    } catch {
      return readAloud();
    }
  } else {
    if (!word || !canUseDictionary(prefs)) return readAloud();
    entry = wordAudio(dictionaryUrl(word, prefs.audioSource), prefs.audioSource);
    if (!entry) return readAloud();
  }

  const { audio } = entry;
  const timeout = !audioUrl && prefs.audioSource === 'youdao' ? 1500 : 2500;
  return new Promise(ready => {
    let attempted = false;
    const timer = setTimeout(fallback, timeout);

    function stop() {
      if (active?.stop !== stop) return;
      active = null;
      clearTimeout(timer);
      audio.onplaying = null;
      audio.onended = null;
      if (audioUrl) release(audio);
      else if (attempted) audio.pause();
      ready();
    }

    function fallback() {
      if (active?.stop !== stop) return;
      stop();
      readAloud();
    }

    function play() {
      attempted = true;
      try {
        if (!audioUrl) audio.currentTime = 0;
        audio.playbackRate = rate;
        audio.play()?.catch(fallback);
      } catch {
        fallback();
      }
    }

    active = { audio, stop, fallback, play };
    audio.onplaying = () => {
      clearTimeout(timer);
      ready();
    };
    audio.onended = stop;
    if (audioUrl) audio.onerror = fallback;
    if (entry.ready) play();
  });
}
