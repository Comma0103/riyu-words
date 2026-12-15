let active;
let context;
let jpodFailures = 0;
const missingAudio = new Set();
const audioCache = new Map();
const prefsKey = 'jp_speech_prefs_v1';

function speechPrefs(saved) {
  return {
    humanWordAudio: saved?.humanWordAudio !== false,
    audioSource: ['auto', 'jpod101', 'youdao'].includes(saved?.audioSource) ? saved.audioSource : 'auto',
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
  jpodFailures = 0;
}

function cleanTerm(text) {
  // 全角波浪号经 NFKC 会变成 ~。保留词中的空白，避免把短语拼成一个词。
  if (typeof text !== 'string') return '';
  const term = text.normalize('NFKC').replace(/^[〜~\s]+|[〜~\s]+$/gu, '');
  if (!/[\p{sc=Han}ぁ-ゖァ-ヶ]/u.test(term) || /[\s\p{P}\p{S}]/u.test(term)) return '';
  return term;
}

function wordTerm(word) {
  const term = cleanTerm(word.kanji);
  return /^[ぁ-ゖァ-ヶ]$/u.test(term) ? '' : term;
}

export function youdaoWordAudioUrl(word) {
  const term = wordTerm(word);
  if (!term) return '';
  let audio = term;
  if (word.kana !== undefined) {
    const kana = cleanTerm(word.kana);
    if (!/^[ぁ-ゖァ-ヶー]+$/u.test(kana)) return '';
    if (!/^[ァ-ヶー]+$/u.test(term)) audio = kana;
  }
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
  const spelling = (word.kanji || '').replace(/[〜～]/g, '').trim();
  const reading = (word.kana || '').replace(/[〜～]/g, '').trim();
  if (/^[ァ-ヶー]+$/u.test(spelling)) return spelling;
  return reading || spelling;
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

  function missing(networkError) {
    if (audioCache.get(url) !== entry) return;
    audioCache.delete(url);
    missingAudio.add(url);
    if (source === 'jpod101') {
      const prefs = loadSpeechPrefs();
      if (networkError && prefs.audioSource === 'auto') jpodFailures++;
      if (prefs.audioSource === 'auto' && canUseDictionary(prefs)) {
        for (const backup of entry.backups || []) wordAudio(backup, 'youdao');
      }
    }

    if (active?.audio === audio) active.fallback();
    release(audio);
  }

  // 这两个监听跟随缓存条目。切词或等待超时后，仍需检查下载结果。
  audio.onerror = () => missing(true);
  audio.onloadedmetadata = () => {
    if (audioCache.get(url) !== entry || entry.ready) return;
    audio.onloadedmetadata = null;
    if (source === 'jpod101') {
      // 约 5.6947 秒的英文提示音表示未收录，不算网络故障。
      if (!Number.isFinite(audio.duration) || audio.duration <= 0 || audio.duration > 4.5) {
        missing(false);
        return;
      }
      jpodFailures = 0;
    }
    entry.ready = true;
    if (active?.audio === audio) active.play();
  };
  return entry;
}

function dictionaryUrl(word, source) {
  return source === 'jpod101' ? humanWordAudioUrl(word) : youdaoWordAudioUrl(word);
}

function dictionarySources(source) {
  if (source !== 'auto') return [source];
  return jpodFailures >= 2 ? ['youdao'] : ['jpod101', 'youdao'];
}

function canUseDictionary(prefs) {
  return prefs.humanWordAudio && globalThis.navigator?.onLine !== false;
}

export function prefetchWordAudio(words) {
  if (!globalThis.Audio) return;
  const prefs = loadSpeechPrefs();
  if (!canUseDictionary(prefs)) return;

  for (const word of words) {
    if (!word || word.audioUrl) continue;
    for (const source of dictionarySources(prefs.audioSource)) {
      const entry = wordAudio(dictionaryUrl(word, source), source);
      if (!entry) continue;
      if (source === 'jpod101' && prefs.audioSource === 'auto') {
        // 「製造」和「製造する」可共用真人音，有道需要分别预热。
        entry.backups ??= new Set();
        entry.backups.add(youdaoWordAudioUrl(word));
      }
      break;
    }
  }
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

  if (!globalThis.Audio || (!audioUrl && !word)) return readAloud();
  const sources = audioUrl ? ['explicit'] : dictionarySources(prefs.audioSource);

  return new Promise(ready => {
    function next() {
      const source = sources.shift();
      if (!source || (!audioUrl && !canUseDictionary(prefs))) {
        readAloud();
        ready();
        return;
      }

      let entry;
      if (audioUrl) {
        try {
          entry = { audio: new Audio(audioUrl), ready: true };
        } catch {
          return next();
        }
      } else {
        entry = wordAudio(dictionaryUrl(word, source), source);
        if (!entry) return next();
      }

      const autoJpod = source === 'jpod101' && prefs.audioSource === 'auto';
      let timeout = 2500;
      if (autoJpod) timeout = 1800;
      if (source === 'youdao') timeout = 1500;
      startPlayback(entry, { rate, timeout, autoJpod, audioUrl }, ready, next);
    }

    next();
  });
}

// 每次尝试只管理当前音源。切词结束整次朗读，失败才接着尝试下一层。
function startPlayback(entry, { rate, timeout, autoJpod, audioUrl }, ready, next) {
  const { audio } = entry;
  let attempted = false;
  const timer = setTimeout(() => {
    if (active?.stop !== stop) return;
    if (autoJpod) jpodFailures++;
    fallback();
  }, timeout);

  function detach() {
    if (active?.stop !== stop) return false;
    active = null;
    clearTimeout(timer);
    audio.onplaying = null;
    audio.onended = null;
    if (audioUrl) release(audio);
    else if (attempted) audio.pause();
    return true;
  }

  function stop() {
    if (detach()) ready();
  }

  function fallback() {
    if (detach()) next();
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
    if (active?.stop !== stop) return;
    clearTimeout(timer);
    ready();
  };
  audio.onended = stop;
  if (audioUrl) audio.onerror = fallback;
  if (entry.ready) play();
}
