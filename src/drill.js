import { shuffle } from './quiz.js';
import { inLessonScope } from './scheduler.js';

const weights = { 有漏洞: 5, 未练: 4, 练习中: 2, 已熟练: 1 };

export function pointStatus(stat) {
  if (!stat || stat.right + stat.wrong === 0) return '未练';
  const { right, wrong, streak } = stat;
  if (wrong > right || (wrong > 0 && streak === 0)) return '有漏洞';
  if (right - wrong >= 3 && streak >= 2) return '已熟练';
  return '练习中';
}

export function lessonDrillSummary(drillData, drillSave) {
  const rows = new Map();
  for (const { lesson, id } of drillData.points) {
    if (!rows.has(lesson)) {
      rows.set(lesson, { lesson, mastered: 0, weak: 0, practiced: 0, totalPoints: 0, questionCount: 0, wrongCount: 0 });
    }
    const row = rows.get(lesson);
    const status = pointStatus(drillSave?.points?.[id]);
    row.totalPoints++;
    if (status !== '未练') row.practiced++;
    if (status === '有漏洞') row.weak++;
    if (status === '已熟练') row.mastered++;
  }

  for (const { id, lesson } of drillData.questions) {
    const row = rows.get(lesson);
    row.questionCount++;
    if (drillSave?.wrong?.[id]?.wrongCount > 0) row.wrongCount++;
  }
  return [...rows.values()].sort((a, b) => a.lesson - b.lesson);
}

function drawMix(pool, limit, random) {
  const round = [];
  while (round.length < limit) {
    const previous = round.at(-1)?.pointId;
    const others = pool.filter(item => item.question.pointId !== previous);
    const choices = others.length ? others : pool;
    let ticket = random() * choices.reduce((sum, item) => sum + item.weight, 0);
    const picked = choices.find(item => {
      ticket -= item.weight;
      return ticket < 0;
    }) || choices.at(-1);

    // 只剩同一考点时，优先插到前面两个不同考点之间。
    let gap = -1;
    if (!others.length) {
      gap = round.findLastIndex((q, i) => q.pointId !== previous && round[i - 1]?.pointId !== previous);
    }
    if (gap < 0) round.push(picked.question);
    else round.splice(gap, 0, picked.question);
    pool.splice(pool.indexOf(picked), 1);
  }
  return round;
}

function withOptions(question, random) {
  const choices = question.choices.map((text, i) => ({ text, kana: question.choiceKana?.[i] || text }));
  const options = shuffle(choices, random);
  if (question.type === 'order' && options.length > 1 && checkDrillAnswer(question, options.map(o => o.text))) {
    options.push(options.shift());
  }
  return { ...question, options };
}

export function buildDrillRound(drillData, drillSave, {
  lessons = 0, mode = 'mix', count = 10, pointIds = null, random = Math.random
} = {}) {
  const selected = pointIds && new Set(pointIds);
  const pool = [];
  for (const question of drillData.questions) {
    if (!inLessonScope(question.lesson, lessons)) continue;
    if (selected && !selected.has(question.pointId)) continue;
    const status = pointStatus(drillSave?.points?.[question.pointId]);
    const mistakes = drillSave?.wrong?.[question.id]?.wrongCount || 0;
    if (mode === 'wrong' && !mistakes) continue;
    if (mode === 'weak' && status === '已熟练') continue;
    const weight = weights[status] + (mistakes ? 3 : 0);
    const priority = mode === 'wrong' ? mistakes : weights[status];
    pool.push({ question, weight, priority });
  }

  const limit = count <= 0 ? pool.length : Math.min(count, pool.length);
  if (mode === 'mix') return drawMix(pool, limit, random).map(q => withOptions(q, random));

  // 先打散同档题目，再按错次或考点状态排序。
  const ranked = shuffle(pool, random).sort((a, b) => b.priority - a.priority);
  return ranked.slice(0, limit).map(item => withOptions(item.question, random));
}

export function checkDrillAnswer(question, given) {
  if (question.type !== 'order') return given === question.answer;
  return Array.isArray(given) && given.length === question.answer.length && given.join('') === question.answer.join('');
}

export function applyDrillAnswer(drillSave, question, isCorrect, today) {
  const points = { ...drillSave?.points };
  const wrong = { ...drillSave?.wrong };
  const { pointId, id } = question;
  const old = points[pointId] || { right: 0, wrong: 0, streak: 0 };
  points[pointId] = {
    right: old.right + Number(isCorrect),
    wrong: old.wrong + Number(!isCorrect),
    streak: isCorrect ? old.streak + 1 : 0,
    lastDate: today
  };

  // 保留刷对的日期，跨设备合并时才能区分清零与从未做错。
  if (!isCorrect || wrong[id]) {
    const wrongCount = isCorrect ? 0 : (wrong[id]?.wrongCount || 0) + 1;
    wrong[id] = { wrongCount, lastDate: today };
  }
  return { points, wrong };
}

export function summarizeRound(results, drillData, beforeDrill, afterDrill) {
  const lessons = new Map();
  const mistakes = new Map();
  let correct = 0;
  for (const { question, isCorrect } of results) {
    const { lesson, pointId } = question;
    if (!lessons.has(lesson)) lessons.set(lesson, { lesson, total: 0, correct: 0 });
    const row = lessons.get(lesson);
    row.total++;
    row.correct += Number(isCorrect);
    correct += Number(isCorrect);
    mistakes.set(pointId, (mistakes.get(pointId) || 0) + Number(!isCorrect));
  }

  const weakPoints = [];
  const newlyMastered = [];
  for (const point of drillData.points) {
    if (!mistakes.has(point.id)) continue;
    const wrongCount = mistakes.get(point.id);
    const before = pointStatus(beforeDrill?.points?.[point.id]);
    const after = pointStatus(afterDrill?.points?.[point.id]);
    if (wrongCount || after === '有漏洞') weakPoints.push({ ...point, wrongCount });
    if (before !== '已熟练' && after === '已熟练') newlyMastered.push(point);
  }
  weakPoints.sort((a, b) => b.wrongCount - a.wrongCount);
  const total = results.length;
  const byLesson = [...lessons.values()].sort((a, b) => a.lesson - b.lesson);
  return { total, correct, wrongCount: total - correct, weakPoints, newlyMastered, byLesson };
}
