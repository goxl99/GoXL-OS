# GoXL Tech restricted access: Stage 1 plan

**Goal:** A 'Tech Member' role that sees only its own and linked work, plus GoXL Tech projects, document review and a dashboard.
**Architecture:** New tables readable directly only by leads; members go through security-definer functions, so hidden columns never leave the database. Old data closes because is_active_staff()/page_level() exclude Tech Member.
**Spec:** GoXL Tech access design (project doc claude/goxl-tech-access-design.md).

## Global constraints
Plain HTML/JS. No change to existing screens beyond a new nav item and role option. No live changes without the owner's go-ahead. Commit only when asked.

## Review focus
Member calling tables/functions directly; guessing another person's task or file id; disabled member; review of a file by a non-lead; dependency loops.

## Tasks
1. supabase/migrations/20261226000001_tech_member.sql + tests in tests/db/rls.test.sql (run tests/db/run.sh, 0 failed).
2. web/goxlos/js/tech.js + css/tech.css: member workspace; lead page (projects, tasks, review, dashboard).
3. Role option (app.js ROLES, invite-user ROLES); ai/gcal/whatsapp refuse Tech Member.
4. tests/e2e/tech_ui.py; run existing e2e suite.

Stage 2 (separate plan): Tech leads, WhatsApp chats, per-person grants for them.
