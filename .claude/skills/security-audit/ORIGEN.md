# De dónde sale este skill

Copia sin cambios de `skills/security-audit/` del repositorio de Cloudflare
https://github.com/cloudflare/security-audit-skill (licencia MIT, ver `LICENSE`), traída el 18 nov 2026 para la
fase 0 del plan de seguridad de EVE (`docs/plan-seguridad.md`, punto 53 de `docs/contexto.md`).

- Versión fija: commit `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8` (14 sep 2026, «Clarify guidance and full audit
  modes»).
- Revisado antes de agregarlo: `SKILL.md` completo; los dos validadores (`validate-findings.cjs`,
  `validate-coverage-ledger.cjs`) solo leen el archivo que se les pasa (sin red, sin escribir, sin ejecutar otros
  programas); en las guías, los únicos comandos son esos dos validadores y los únicos enlaces son a GitHub, al blog
  de Cloudflare y a skills.sh. Sus pruebas (`*.test.cjs`) no se corrieron.
- No se edita aquí: lo propio de EVE va en `.claude/skills/eve-seguridad/`. Para actualizarlo, se trae otra versión
  fija, se revisa igual y se anota aquí.
