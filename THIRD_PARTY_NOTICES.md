# Third-party notices

## Matt Pocock skills (adapted)

`mygrace-grilling` and `mygrace-domain-modeling` are adapted from the
`grilling`, `grill-me`, `grill-with-docs` and `domain-modeling` skills in
[mattpocock/skills](https://github.com/mattpocock/skills), licensed under the
MIT License:

> MIT License
>
> Copyright (c) 2026 Matt Pocock
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

The MyGRACE versions are rewritten for MyGRACE's indexes, trust model and
artifact rules; the `grill-me` and `grill-with-docs` wrappers were folded into
`mygrace-grilling` instead of shipping as separate skills.

## HumanLayer show-me (adapted)

`mygrace-show-me` is adapted from the `show-me` skill in
[humanlayer/skills](https://github.com/humanlayer/skills), licensed under the
MIT License:

> MIT License
>
> Copyright (c) 2026 HumanLayer
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

The MyGRACE version is rewritten for MyGRACE's inspect/diagram surfaces and
security rules (no raw `Bash(open)`, bounded self-contained HTML under
`.mygrace/show-me/`).
## dev-skills (concepts and adapted material)

MyGRACE's verification-readiness and adoption-guard design (ADR-17) draws on
[`coder-xieshijie/dev-skills`](https://github.com/coder-xieshijie/dev-skills) at
commit `aaa962c` (2026-12-09), licensed under the MIT License:

> MIT License
>
> Copyright (c) 2026 Xie Shijie
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

The MyGRACE versions are rewritten/ported for MyGRACE's XML indexes, trust
model, DSH plugin API and Bun/Node runtime; they are not verbatim copies.
dev-skills itself also adapts `mattpocock/skills` and
`cathrynlavery/diagram-design` (see its `THIRD_PARTY_NOTICES.md`); if MyGRACE
later adapts those files, their notices must be added here too.

## pstack companion pack (optional, pinned)

The optional pstack companion pack distributed in `packages/pstack-pack` is
vendored from [cursor/plugins/pstack](https://github.com/cursor/plugins/tree/main/pstack)
at commit `52d0bb07a1618e8b5e097efa206f5f5352ae5898` (version 0.15.51,
2026-12-16), licensed under the MIT License:

> MIT License
>
> Copyright (c) 2026 Lauren Tan
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

The archive is installed only on explicit `mygrace setup install --pstack`. The
DSH adapter (`docs/harness/pstack-dsh.md`), bridge skill
(`skills/pstack/SKILL.md`) and `PSTACK_PIN.json` are MyGRACE material, not
upstream pstack; upstream's original LICENSE is preserved inside the archive.

## dev-skills review criteria and cross-family review guidance (adapted)

`skills/mygrace/grace-reviewer/SKILL.md` adapts the five review criteria from
`skills/review-rules/SKILL.md`, and
`docs/harness/cross-family-review.md` adapts the `cross-review` and
`cross-model` guidance, in [coder-xieshijie/dev-skills](https://github.com/coder-xieshijie/dev-skills)
at commit `aaa962ce1f4c89859f6970b23edf5bbf9c57a015` (v0.25.0), licensed under
the MIT License (the upstream LICENSE and `THIRD_PARTY_NOTICES.md` are also
preserved in the optional `packages/skill-packs` archive; the latter credits
`mattpocock/skills` and `cathrynlavery/diagram-design`, as noted in the
dev-skills section above):

> MIT License
>
> Copyright (c) 2026 Xie Shijie
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

`review-rules` and `agent-prompt-rules` come from the same MIT-licensed upstream
pack; this release adapts the review criteria and cross-review/cross-model
guidance, while `agent-prompt-rules` remains unmodified reference content in the
optional pack.

## DevOps-Security-Agent-Skills (optional knowledge pack)

The optional DevOps-Security v2.0.0 pack under `packages/skill-packs` is
vendored from [BagelHole/DevOps-Security-Agent-Skills](https://github.com/BagelHole/DevOps-Security-Agent-Skills)
at commit `0365f57a079b1332f95cf26e31dd2d5332a8399f` (2026-05-22), licensed
under the MIT License:

> MIT License
>
> Copyright (c) 2026 Toby Miller
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

The pack preserves the upstream `LICENSE`; its 163 `SKILL.md` files are
untrusted reference knowledge, installed only on explicit
`mygrace setup install --devops-security`, and never auto-run. Nine of its
skills are cited as a checklist in `docs/security-self-audit.md`.

## Cloudflare security-audit-skill (MIT)

Pinned reference: `cloudflare/security-audit-skill` commit `ff8913c`
(https://github.com/cloudflare/security-audit-skill). License: MIT,
Copyright (c) 2025-2026 Cloudflare, Inc.

MyGRACE adapts the threat-model format and audit methodology as an optional
external review workflow; it does not bundle the skill directory, its scripts or
any runtime code. The bridge is `docs/harness/security-audit-skill.md`; the
threat model is `docs/security/threat-model.md`.

## DeadInternetStudios 100x-engineer-skill (MIT, ideas only)

Reference: `DeadInternetStudios/100x-engineer-skill` v0.2.0
(https://github.com/DeadInternetStudios/100x-engineer-skill), MIT License,
Copyright (c) 2026 Dead Internet Studios.

MyGRACE adapts three concepts in its own implementation — receipts assembled
from evidence, a mutation-proof ledger, and security-design rules. No 100x code,
CLI, DSH plugin, skills, judge, formal checker or runtime dependency is bundled.
Bridge/attribution: `docs/harness/100x-ideas.md`.
