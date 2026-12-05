# Roneira AI HIFI task guardrails

Work in the canonical `src/`, `ml/`, `supabase/` and supporting `data/` paths.
See [Architecture](ARCHITECTURE.md#canonical-surfaces) for runtime boundaries,
the [README](README.md#training-and-testing) for checks, and
[Milestone M5](https://github.com/aaron-seq/Roneira-AI-HIFI/milestone/5) / [Project #16](https://github.com/users/aaron-seq/projects/16) for current priorities. Legacy services are recoverable
from Git history, not supported development entrypoints.

## Guardrails

- Treat `audit_log` as append-only; preserve the narrow account-unlink contract.
- Do not store volatile market prices in Supabase.
- Keep browser ML calls behind Next.js routes and enforce the private service token.
- Use Twelve Data first where supported, with yfinance fallback through `ml/`.
- Keep launch authentication on Supabase email/password, with username resolution
  in the existing login route.
