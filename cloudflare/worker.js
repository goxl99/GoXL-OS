// Optional: serve the Pages project under www.goxl.in/goxlos when the root site lives elsewhere.
const PAGES_ORIGIN = 'https://goxl-os.pages.dev'; // change to your Pages URL
export default {
  async fetch(req) {
    const u = new URL(req.url);
    return fetch(new Request(PAGES_ORIGIN + u.pathname + u.search, req));
  },
};
