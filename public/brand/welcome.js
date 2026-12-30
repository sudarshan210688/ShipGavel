(() => {
  const box = document.getElementById('sg-intro');
  const button = document.getElementById('sg-continue');
  if (!box || !button) return;
  const key = 'shipgavel.welcome.v1';
  let dismissed = false;
  try { dismissed = localStorage.getItem(key) === 'seen'; } catch {}
  function sync() {
    const route = location.hash.split('?')[0];
    box.hidden = dismissed || !['', '#/', '#/loader', '#/loader/'].includes(route);
  }
  button.addEventListener('click', () => {
    dismissed = true;
    try { localStorage.setItem(key, 'seen'); } catch {}
    sync();
    const main = document.querySelector('#root main');
    if (main) main.focus({preventScroll:true});
    window.scrollTo(0,0);
  });
  window.addEventListener('hashchange', sync);
  sync();
})();
