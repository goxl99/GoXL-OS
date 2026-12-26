/* Vision Board link for every signed-in person: side menu (team, Tech Members, admin) and client portal tabs.
 * The board itself is its own page (vision/) so only that page is allowed to load web photos. */
(function () {
  'use strict';
  var open = function () { location.href = 'vision/'; };
  function make(cls, html) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = cls + ' visionlink'; b.title = 'Vision Board'; b.innerHTML = html; b.onclick = open;
    return b;
  }
  function add() {
    var me = window.GX_ME, S = window.GXApp && GXApp.S;
    if (window.GX_DEMO || !me || (S && S.as)) return;
    if (me.isClient) {
      var tabs = document.querySelector('#main .pbanner + .tabs');
      if (tabs && !tabs.querySelector('.visionlink')) tabs.appendChild(make('tab', 'Vision Board'));
      return;
    }
    var nav = document.getElementById('nav');
    if (nav && nav.children.length && !(S && S.portal) && !nav.querySelector('.visionlink'))
      nav.appendChild(make('ni', '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/></svg><span class="t">Vision Board</span>'));
  }
  var watch = new MutationObserver(add);
  ['nav', 'main'].forEach(function (id) { var el = document.getElementById(id); if (el) watch.observe(el, { childList: true }); });
  add();
})();
