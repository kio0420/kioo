import './style.css';

const app = document.getElementById('app');
if (app) {
  const title = document.createElement('h1');
  title.textContent = '台灣交通百年互動地圖';
  const note = document.createElement('p');
  note.textContent = '開發中，地圖尚未完成。';
  app.replaceChildren(title, note);
}
