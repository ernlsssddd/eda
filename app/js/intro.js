// Анкета по шагам при первом открытии: что спрашиваем и когда показываем.
import { validateProfile } from './norm.js';

// Последний шаг (бюджет) необязателен: его можно оставить пустым.
export const INTRO_STEPS = [['sex'], ['age'], ['height', 'weight'], ['activity'], ['goal'], ['budgetWeek']];

// Показываем только тому, кто ничего ещё не записывал и не нажимал «Пропустить».
export const needsIntro = data => !data.introSkipped && !data.profile &&
  !data.entries.length && !data.custom.length && !data.weights.length;

// Ошибки только тех вопросов, что на этом шаге.
export function stepErrors(answers, step) {
  const { errors } = validateProfile(answers);
  return Object.fromEntries(INTRO_STEPS[step].filter(f => errors[f]).map(f => [f, errors[f]]));
}

// Дальше первого неотвеченного вопроса не пускаем (например, после перезагрузки страницы).
export function allowedStep(answers, step) {
  const first = INTRO_STEPS.findIndex((_, i) => Object.keys(stepErrors(answers, i)).length > 0);
  return Math.min(step, first < 0 ? INTRO_STEPS.length - 1 : first);
}
