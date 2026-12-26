// Approval page for the Claude connector (Supabase OAuth server). Shows who is asking, then Allow / Cancel.
(function () {
  var cfg = window.GX_CONFIG || {};
  var $ = function (i) { return document.getElementById(i); };
  var msg = $('msg');
  function say(t) { msg.textContent = t; msg.hidden = false; }
  if (!cfg.supabaseUrl) { say('GoXL OS is not configured.'); return; }
  var authId = new URLSearchParams(location.search).get('authorization_id');
  if (!authId) { say('This page is opened by Claude when you add the connector. Nothing to do here.'); return; }
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });

  async function show() {
    var s = (await sb.auth.getSession()).data.session;
    $('login').hidden = !!s; $('ask').hidden = true;
    if (!s) { say('Sign in with your GoXL OS login to continue.'); return; }
    var r = await sb.auth.oauth.getAuthorizationDetails(authId);
    if (r.error || !r.data) { say('This request has expired. Go back to Claude and try adding the connector again.'); return; }
    if (r.data.redirect_url) { location.assign(r.data.redirect_url); return; } // already approved earlier
    $('who').textContent = s.user.email;
    $('app').textContent = (r.data.client && r.data.client.name) || 'An application';
    msg.hidden = true; $('ask').hidden = false;
  }
  async function decide(approve) {
    $('ok').disabled = $('no').disabled = true;
    var r = approve ? await sb.auth.oauth.approveAuthorization(authId) : await sb.auth.oauth.denyAuthorization(authId);
    if (r.error || !r.data || !r.data.redirect_url) { say('Something went wrong. Go back to Claude and try again.'); return; }
    location.assign(r.data.redirect_url);
  }
  $('login').addEventListener('submit', async function (e) {
    e.preventDefault();
    var r = await sb.auth.signInWithPassword({ email: $('em').value.trim(), password: $('pw').value });
    $('pw').value = '';
    if (r.error) { say('Wrong email or password.'); return; }
    show();
  });
  $('ok').onclick = function () { decide(true); };
  $('no').onclick = function () { decide(false); };
  show();
})();
