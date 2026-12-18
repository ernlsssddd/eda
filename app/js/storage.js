// Все данные - только на этом устройстве, в хранилище браузера. Сервера нет.
const KEY = 'eda-i-byudzhet.v1';

export function loadData() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY));
    return parsed && typeof parsed === 'object' ? parsed : { version: 1 };
  } catch {
    return { version: 1 };
  }
}

export function saveData(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
