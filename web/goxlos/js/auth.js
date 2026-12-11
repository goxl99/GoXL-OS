/* Sign-in screens: login, forgot password, set password (invite / reset / temporary password). */
(function () {
  'use strict';
  var BOOT_HASH = location.hash;                 // read before supabase-js clears it
  var root, sb;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function frame(inner) {
    root.innerHTML = '<div class="authcard"><img src="' + ((window.GXApp && GXApp.logoFull && GXApp.logoFull()) || '') + '" alt="GoXL" class="authlogo">' + inner + '</div>';
    root.classList.add('on');
  }
  function note(msg, bad) { var n = root.querySelector('.authmsg'); if (n) { n.textContent = msg || ''; n.className = 'authmsg' + (bad ? ' bad' : ''); } }

  function loginScreen(msg) {
    return new Promise(function (resolve) {
      frame('<h2>Sign in to GoXL OS</h2><p class="muted sm">Team and client logins are created by GoXL. Ask your admin if you need one.</p>' +
        '<form id="af"><label class="f">Email<input id="ae" type="email" autocomplete="username" required></label>' +
        '<label class="f">Password<input id="ap" type="password" autocomplete="current-password" required></label>' +
        '<div class="authmsg"></div><button class="btn pri" style="width:100%;justify-content:center" type="submit">Sign in</button></form>' +
        '<p class="sm" style="margin:14px 0 0"><a href="#" id="afg">Forgot password?</a></p>');
      note(msg, true);
      root.querySelector('#af').onsubmit = async function (e) {
        e.preventDefault();
        var btn = root.querySelector('button[type=submit]'); btn.disabled = true; note('Signing in…');
        var r = await sb.auth.signInWithPassword({ email: root.querySelector('#ae').value.trim(), password: root.querySelector('#ap').value });
        if (r.error) { btn.disabled = false; note('That email and password did not match.', true); return; }
        resolve(r.data.session);
      };
      root.querySelector('#afg').onclick = function (e) { e.preventDefault(); forgotScreen().then(function () { loginScreen().then(resolve); }); };
    });
  }

  function forgotScreen() {
    return new Promise(function (resolve) {
      frame('<h2>Reset your password</h2><p class="muted sm">Enter your email. If it has a GoXL login, we will send a link.</p>' +
        '<form id="af"><label class="f">Email<input id="ae" type="email" required></label><div class="authmsg"></div>' +
        '<button class="btn pri" style="width:100%;justify-content:center" type="submit">Send reset link</button></form>' +
        '<p class="sm" style="margin:14px 0 0"><a href="#" id="aback">Back to sign in</a></p>');
      root.querySelector('#aback').onclick = function (e) { e.preventDefault(); resolve(); };
      root.querySelector('#af').onsubmit = async function (e) {
        e.preventDefault();
        await sb.auth.resetPasswordForEmail(root.querySelector('#ae').value.trim(), { redirectTo: GXStore.cfg.siteUrl || location.origin + location.pathname });
        note('If that email has a login, a reset link is on its way.');   // same answer either way
      };
    });
  }

  function setPasswordScreen(why) {
    return new Promise(function (resolve) {
      var lead = why === 'temp' ? 'Your password was set by GoXL. Choose your own before you continue.'
        : why === 'invite' ? 'Welcome. Choose a password to finish setting up your login.' : 'Choose a new password.';
      frame('<h2>Choose a password</h2><p class="muted sm">' + esc(lead) + ' Use at least 10 characters.</p>' +
        '<form id="af"><label class="f">New password<input id="ap" type="password" autocomplete="new-password" minlength="10" required></label>' +
        '<label class="f">Repeat password<input id="ap2" type="password" autocomplete="new-password" minlength="10" required></label>' +
        '<div class="authmsg"></div><button class="btn pri" style="width:100%;justify-content:center" type="submit">Save password</button></form>');
      root.querySelector('#af').onsubmit = async function (e) {
        e.preventDefault();
        var a = root.querySelector('#ap').value, b = root.querySelector('#ap2').value;
        if (a.length < 10) return note('Use at least 10 characters.', true);
        if (a !== b) return note('The two passwords do not match.', true);
        var r = await sb.auth.updateUser({ password: a });
        if (r.error) return note(r.error.message, true);
        await sb.rpc('clear_must_change_password');
        resolve();
      };
    });
  }

  function blockedScreen(text) {
    frame('<h2>No access</h2><p class="muted sm">' + esc(text) + '</p><button class="btn" id="aso">Sign out</button>');
    root.querySelector('#aso').onclick = function () { GXAuth.signOut(); };
    return new Promise(function () {});
  }

  async function getProfile(uid) {
    var r = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
    return r.data || null;
  }

  window.GXAuth = {
    start: async function () {
      root = document.getElementById('auth'); sb = GXStore.sb;
      var hp = new URLSearchParams(BOOT_HASH.replace(/^#/, ''));
      var type = hp.get('type'), linkErr = hp.get('error_description');
      var s = (await sb.auth.getSession()).data.session;
      if (BOOT_HASH) history.replaceState(null, '', location.pathname + location.search);
      var msg = linkErr ? 'That link has expired or was already used. Request a new one.' : '';
      if (!s) s = await loginScreen(msg);
      else if (type === 'invite' || type === 'recovery') await setPasswordScreen(type);

      var p = await getProfile(s.user.id);
      if (!p) return blockedScreen('This login is not linked to a GoXL profile. Ask your admin to add you.');
      if (p.status === 'Disabled') return blockedScreen('This login has been disabled. Ask your admin if this is a mistake.');
      if (p.must_change_password) { await setPasswordScreen('temp'); p.must_change_password = false; }
      if (p.status === 'Invited') { await sb.rpc('activate_me'); p.status = 'Active'; }
      root.classList.remove('on'); root.innerHTML = '';
      return p;
    },
    changePassword: async function () { root = document.getElementById('auth'); await setPasswordScreen('change'); root.classList.remove('on'); root.innerHTML = ''; if (window.toast) window.toast('Password changed'); },
    signOut: async function () { try { await sb.auth.signOut(); } finally { location.reload(); } }
  };
})();
