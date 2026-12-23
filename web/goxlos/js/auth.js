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

  var EMAIL_KEY = 'goxl.lastEmail';
  function lastEmail() { try { return localStorage.getItem(EMAIL_KEY) || ''; } catch (e) { return ''; } }
  function keepEmail(v) { try { localStorage.setItem(EMAIL_KEY, v); } catch (e) {} }
  function redirectUrl() { return GXStore.cfg.siteUrl || location.origin + location.pathname; }
  function tooSoon(err) { return !!err && (err.status === 429 || /rate limit|only request this after/i.test(err.message || '')); }

  // otp_disabled is how Supabase says "no such login" for a sign-in link; every other error means no mail went out.
  function sendFailed(err) { return !!err && err.code !== 'otp_disabled' && !/signups not allowed/i.test(err.message || ''); }
  var SEND_FAILED = 'We could not send the email. Please contact GoXL to get back in.';

  // A person who came by an invite or reset link must finish choosing a password, even after a reload.
  function needPw(uid, on) {
    var k = 'goxl.needPw.' + uid;
    try {
      if (on === true) localStorage.setItem(k, '1'); else if (on === false) localStorage.removeItem(k);
      return !!localStorage.getItem(k);
    } catch (e) { return !!on; }
  }
  // Ask the browser to save (or replace) this password. Chrome and Edge support it; others use their own prompt.
  function savePassword(email, password) {
    try {
      if (window.PasswordCredential && email) navigator.credentials.store(new window.PasswordCredential({ id: email, password: password })).catch(function () {});
    } catch (e) {}
  }

  function loginScreen(msg) {
    return new Promise(function (resolve) {
      frame('<h2>Sign in to GoXL OS</h2><p class="muted sm">Team and client logins are created by GoXL. Ask your admin if you need one.</p>' +
        '<form id="af"><label class="f">Email<input id="ae" name="email" type="email" autocomplete="username" value="' + esc(lastEmail()) + '" required></label>' +
        '<label class="f">Password<input id="ap" name="password" type="password" autocomplete="current-password" required></label>' +
        '<label class="sm" style="display:flex;gap:6px;align-items:center;margin:0 0 8px"><input id="ashow" type="checkbox" style="width:auto"> Show password</label>' +
        '<div class="authmsg"></div><button class="btn pri" style="width:100%;justify-content:center" type="submit">Sign in</button></form>' +
        '<button class="btn" id="alink" type="button" style="width:100%;justify-content:center;margin-top:10px">Email me a sign-in link instead</button>' +
        '<p class="sm" style="margin:14px 0 0"><a href="#" id="afg">Forgot password?</a></p>');
      note(msg, true);
      root.querySelector('#ashow').onchange = function () { root.querySelector('#ap').type = this.checked ? 'text' : 'password'; };
      root.querySelector('#alink').onclick = async function () {
        var field = root.querySelector('#ae'), email = field.value.trim(), btn = this;
        if (!email || !field.checkValidity()) { note('Type your email first, then ask for the link.', true); field.focus(); return; }
        btn.disabled = true; note('Sending…'); keepEmail(email);
        var r = await sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false, emailRedirectTo: redirectUrl() } });
        if (tooSoon(r.error)) note('A link was just sent. Check your inbox, or try again in a minute.', true);
        else if (sendFailed(r.error)) note(SEND_FAILED, true);
        else note('If that email has a login, a sign-in link is on its way. Open it on this device.');   // same answer for unknown emails
        setTimeout(function () { btn.disabled = false; }, 60000);
      };
      root.querySelector('#af').onsubmit = async function (e) {
        e.preventDefault();
        var btn = root.querySelector('button[type=submit]'); btn.disabled = true; note('Signing in…');
        var email = root.querySelector('#ae').value.trim();
        var r = await sb.auth.signInWithPassword({ email: email, password: root.querySelector('#ap').value });
        if (r.error) { btn.disabled = false; note('That email and password did not match. Use "Email me a sign-in link" to get in without it.', true); return; }
        keepEmail(email);
        savePassword(email, root.querySelector('#ap').value);
        needPw(r.data.session.user.id, false);   // they know their password
        resolve(r.data.session);
      };
      root.querySelector('#afg').onclick = function (e) { e.preventDefault(); forgotScreen().then(function () { loginScreen().then(resolve); }); };
    });
  }

  function forgotScreen() {
    return new Promise(function (resolve) {
      frame('<h2>Reset your password</h2><p class="muted sm">Enter your email. If it has a GoXL login, we will send a link.</p>' +
        '<form id="af"><label class="f">Email<input id="ae" type="email" autocomplete="username" value="' + esc(lastEmail()) + '" required></label><div class="authmsg"></div>' +
        '<button class="btn pri" style="width:100%;justify-content:center" type="submit">Send reset link</button></form>' +
        '<p class="sm" style="margin:14px 0 0"><a href="#" id="aback">Back to sign in</a></p>');
      root.querySelector('#aback').onclick = function (e) { e.preventDefault(); resolve(); };
      root.querySelector('#af').onsubmit = async function (e) {
        e.preventDefault();
        var r = await sb.auth.resetPasswordForEmail(root.querySelector('#ae').value.trim(), { redirectTo: redirectUrl() });
        if (tooSoon(r && r.error)) return note('A link was just sent. Check your inbox, or try again in a minute.', true);
        if (sendFailed(r && r.error)) return note(SEND_FAILED, true);
        note('If that email has a login, a reset link is on its way.');   // same answer for unknown emails
      };
    });
  }

  function setPasswordScreen(why, email) {
    return new Promise(function (resolve) {
      var lead = why === 'temp' ? 'Your password was set by GoXL. Choose your own before you continue.'
        : why === 'invite' ? 'Welcome. Choose a password to finish setting up your login.' : 'Choose a new password.';
      frame('<h2>Choose a password</h2><p class="muted sm">' + esc(lead) + ' Use at least 10 characters.</p>' +
        '<form id="af">' +
        // Password managers need the email beside the new password, or they keep offering the old one.
        '<label class="f">Email<input name="email" type="email" autocomplete="username" value="' + esc(email || '') + '" readonly></label>' +
        '<label class="f">New password<input id="ap" type="password" autocomplete="new-password" minlength="10" required></label>' +
        '<label class="f">Repeat password<input id="ap2" type="password" autocomplete="new-password" minlength="10" required></label>' +
        '<div class="authmsg"></div><button class="btn pri" style="width:100%;justify-content:center" type="submit">Save password</button></form>');
      root.querySelector('#af').onsubmit = async function (e) {
        e.preventDefault();
        var a = root.querySelector('#ap').value, b = root.querySelector('#ap2').value;
        if (a.length < 10) return note('Use at least 10 characters.', true);
        if (a !== b) return note('The two passwords do not match.', true);
        var r = await sb.auth.updateUser({ password: a });
        if (r.error) return note(r.error.message, true);
        savePassword(email, a);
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
      var byLink = type === 'invite' || type === 'recovery';
      if (s && byLink) needPw(s.user.id, true);
      if (needPw(s.user.id)) { await setPasswordScreen(byLink ? type : 'change', s.user.email); needPw(s.user.id, false); }

      var p = await getProfile(s.user.id);
      if (!p) return blockedScreen('This login is not linked to a GoXL profile. Ask your admin to add you.');
      if (p.status === 'Disabled') return blockedScreen('This login has been disabled. Ask your admin if this is a mistake.');
      if (p.must_change_password) { await setPasswordScreen('temp', s.user.email); p.must_change_password = false; }
      if (p.status === 'Invited') { await sb.rpc('activate_me'); p.status = 'Active'; }
      root.classList.remove('on'); root.innerHTML = '';
      return p;
    },
    changePassword: async function () { root = document.getElementById('auth'); await setPasswordScreen('change', (window.GX_ME || {}).email); root.classList.remove('on'); root.innerHTML = ''; if (window.toast) window.toast('Password changed'); },
    signOut: async function () { try { await sb.auth.signOut({ scope: 'local' }); }   // this device only; other devices stay signed in
     finally { location.reload(); } }
  };
})();
