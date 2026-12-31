(() => {
  const menu = document.querySelector('#menu');
  function toggleMenu(open) {
    document.querySelector('#navigation').classList.toggle('open', open);
    menu.setAttribute('aria-expanded', String(open));
  }
  document.addEventListener('click', e => toggleMenu(menu.contains(e.target) && menu.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      toggleMenu(false);
      menu.focus();
    }
  });
})();
