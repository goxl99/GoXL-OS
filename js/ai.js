/* GoXL Intelligence client.
 * The app was written against `window.claude.use('sample')`. This file provides the same small
 * interface, but sends requests to the `ai` edge function, so the Claude key never reaches the browser. */
(function () {
  'use strict';

  function fail(code, message) { var e = new Error(message || code); e.code = code; return e; }

  async function toImage(blob) {
    // shrink photos before upload: max 1600px, JPEG
    var url = URL.createObjectURL(blob);
    try {
      var im = await new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = url; });
      var r = Math.min(1, 1600 / Math.max(im.width, im.height));
      var cv = document.createElement('canvas');
      cv.width = Math.round(im.width * r); cv.height = Math.round(im.height * r);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      return { media_type: 'image/jpeg', data: cv.toDataURL('image/jpeg', 0.85).split(',')[1] };
    } finally { URL.revokeObjectURL(url); }
  }

  async function toPdf(file) {
    var buf = new Uint8Array(await file.arrayBuffer()), bin = '';
    for (var i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { media_type: 'application/pdf', data: btoa(bin) };
  }

  async function call(body) {
    var cfg = GXStore.cfg, sess = await GXStore.sb.auth.getSession();
    var token = sess.data && sess.data.session && sess.data.session.access_token;
    if (!token) throw fail('unauthorized', 'Please sign in again.');
    var res = await fetch(cfg.supabaseUrl + '/functions/v1/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token, 'apikey': cfg.supabaseAnonKey },
      body: JSON.stringify(body)
    });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      if (res.status === 429) throw fail('rate_limited', out.message);
      if (out.error === 'not_configured') throw fail('not_configured', 'Claude is not set up yet. Add the ANTHROPIC_API_KEY secret.');
      if (out.error === 'feature_off') throw fail('feature_off', 'off');
      throw fail(out.error || 'upstream', out.message || 'Claude could not finish');
    }
    return out;
  }

  async function sample(prompt, opts) {
    opts = opts || {};
    var r = await call({ prompt: String(prompt), tier: opts.modelTier, feature: opts.feature });
    if (opts.onText) opts.onText({ text: r.text });
    return { text: r.text };
  }
  sample.json = async function (prompt, opts) {
    opts = opts || {};
    var images = [];
    for (var i = 0; i < (opts.images || []).length; i++) images.push(await toImage(opts.images[i]));
    var documents = [];
    for (var j = 0; j < (opts.pdfs || []).length; j++) documents.push(await toPdf(opts.pdfs[j]));
    var r = await call({ prompt: String(prompt), tier: opts.modelTier, feature: opts.feature, json: true, images: images, documents: documents, max_tokens: opts.maxTokens });
    return r.json;
  };
  sample.limits = async function () { return { images: true }; };

  window.claude = {
    use: async function (name) {
      if (name === 'sample') return window.GX_DEMO ? null : sample;
      throw new Error('na');
    }
  };
})();
