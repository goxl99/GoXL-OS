// GoXL OS runtime config. Safe to commit: the publishable key is designed to be public;
// access is enforced by row-level security in the database.
//
// Leave supabaseUrl empty to run in DEMO mode (data stays in this browser, like the preview).
window.GX_CONFIG = {
  supabaseUrl: '',          // e.g. https://abcdxyz.supabase.co   (Supabase > Project Settings > API)
  supabaseAnonKey: '',      // the "anon" / publishable key
  siteUrl: 'https://www.goxl.in/goxlos/'   // used in invitation and password-reset emails
};
