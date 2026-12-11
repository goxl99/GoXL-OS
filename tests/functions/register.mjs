// Lets plain Node run an edge function: maps the Deno-only "jsr:" import to a fake Supabase client.
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
