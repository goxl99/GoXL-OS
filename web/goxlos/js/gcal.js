/* Google Calendar connect buttons. The work happens in the `gcal` edge function; this only starts the sign-in at
 * Google, shows what is connected, and disconnects. No Google token ever reaches the browser. */
(function () {
  'use strict';
  var flash = null;
  try {
    var m = /[?&]calendar=(\w+)/.exec(location.search);
    if (m) { flash = m[1]; history.replaceState(null, '', location.pathname + location.hash); }
  } catch (e) { /* ignore */ }

  async function call(route, body) {
    var cfg = GXStore.cfg, sess = await GXStore.sb.auth.getSession();
    var token = sess.data && sess.data.session && sess.data.session.access_token;
    if (!token) throw new Error('Please sign in again.');
    var res = await fetch(cfg.supabaseUrl + '/functions/v1/gcal/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token, 'apikey': cfg.supabaseAnonKey },
      body: JSON.stringify(body || {})
    });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(out.message || 'Google Calendar is not available right now.');
    return out;
  }

  window.GXCal = {
    enabled: function () { return !!(window.GX_CONFIG && GX_CONFIG.googleClientId && !window.GX_DEMO); },
    takeFlash: function () { var f = flash; flash = null; return f; },
    status: function () { return call('status'); },
    connect: async function (kind) { var r = await call('start', { kind: kind }); location.href = r.url; },
    disconnect: function (kind) { return call('disconnect', { kind: kind }); }
  };
})();
