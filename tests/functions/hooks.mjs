export async function resolve(spec, ctx, next) {
  if (spec.startsWith('jsr:@supabase/supabase-js')) return { url: new URL('./fake_supabase_js.mjs', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
