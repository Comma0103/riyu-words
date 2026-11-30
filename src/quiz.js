export function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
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
  const cards = group.map(word => ({ word, question: null }));
  const quizzes = group.flatMap(word => {
    const active = shuffle(getQuestions(word)).slice(0, 1 + Math.floor(Math.random() * 2));
    return active.map(question => ({ word, question }));
  });
  return [...cards, ...quizzes];
}

export function afterAnswer(queue, correct) {
  const [step, ...rest] = queue;
  if (!correct && step) rest.push(step);
  return rest;
}
