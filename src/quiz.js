export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function pickChoices(targetWord, allWords, count = 4) {
  const choices = [targetWord];
  const rank = word => Number(word.pos !== targetWord.pos) * 2 + Number(word.lesson !== targetWord.lesson);
  const pool = shuffle(allWords).sort((a, b) => rank(a) - rank(b));
  for (const word of pool) {
    if (choices.length >= count) break;
    const keys = ['id', 'kanji', 'kana', 'meaningCn'];
    const duplicate = choices.some(other => keys.some(key => other[key] === word[key]));
    if (!duplicate) choices.push(word);
  }
  return shuffle(choices);
}

export function buildSessionBatch(words, getQuestions, batchSize = 5) {
  const group = words.slice(0, batchSize);
  const first = [];
  const practice = [];
  for (const word of group) {
    const active = shuffle(getQuestions(word));
    const intro = active.find(q => q.id === 'jp-to-cn') || active[0];
    const other = active.find(q => q !== intro) || intro;
    first.push({ word, question: intro, firstMeet: true });
    practice.push({ word, question: other, firstMeet: false });
  }
  return [...first, ...practice];
}

export function afterAnswer(queue, correct) {
  const [step, ...rest] = queue;
  if (!correct && step) rest.push(step);
  return rest;
}
