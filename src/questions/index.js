const modules = await Promise.all([
  import('./jp-to-cn.js'),
  import('./cn-to-jp.js'),
  import('./kanji-to-kana.js'),
  import('./cloze.js'),
  import('./listen.js'),
  import('./spell.js')
]);

export const questions = modules.map(module => module.default);

export function getActiveQuestions(word, settings) {
  return questions.filter(question => question.canAsk(word, settings));
}

export default questions;
