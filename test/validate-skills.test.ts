import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { validateSkills } from "../scripts/validate-skills";

const ROOT = resolve(import.meta.dirname, "..");

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-skills-"));
  mkdirSync(join(root, "skills", "mygrace", "grace-alpha"), { recursive: true });
  writeFileSync(
    join(root, "skills", "mygrace", "grace-alpha", "SKILL.md"),
    [
      "---",
      "name: mygrace-alpha",
      'description: "A test skill with a sufficiently long description."',
      'whenToUse: "When testing the skills validator."',
      "---",
      "",
      "# Alpha",
      "",
      "## Usage",
      "",
      "Run `mygrace lint --strict --path .`.",
      "",
    ].join("\r\n")
  );
  writeFileSync(join(root, "AGENTS.md"), "## Skills (1)\n\n| `mygrace-alpha` | test |\n");
  writeFileSync(join(root, "README.md"), "## Skills (1, shared)\n\n| `mygrace-alpha` | test |\n");
  return root;
}

describe("validate:skills", () => {
  test("the repository skills are valid and match the generated bundle", () => {
    const result = validateSkills(ROOT);
    expect(result.issues).toEqual([]);
    expect(result.skills.length).toBe(16);
    expect(result.skills).toContain("mygrace-reviewer");
    expect(result.skills).toContain("mygrace-multiagent-execute");
  });

  test("flags frontmatter, catalog and unknown CLI references", () => {
    const root = fixture();
    try {
      expect(validateSkills(root).issues).toEqual([]);
      // Break name + whenToUse + command reference + catalog count.
      const skillPath = join(root, "skills", "mygrace", "grace-alpha", "SKILL.md");
      writeFileSync(
        skillPath,
        [
          "---",
          "name: wrong-name",
          'description: "A test skill with a sufficiently long description."',
          "---",
          "",
          "# Alpha",
          "",
          "## Usage",
          "",
          "Run `mygrace bogus --nope`.",
          "",
        ].join("\n")
      );
      const broken = validateSkills(root);
      const messages = broken.issues.map((issue) => issue.message).join("\n");
      expect(messages).toContain('frontmatter name "wrong-name" must be "mygrace-alpha"');
      expect(messages).toContain("whenToUse must be present");
      expect(messages).toContain('unknown CLI command "mygrace bogus"');
      // Unknown flag on a real command is also caught.
      writeFileSync(skillPath, "---\nname: mygrace-alpha\ndescription: \"A test skill with a sufficiently long description.\"\nwhenToUse: \"x\"\n---\n\n# Alpha\n\n## Usage\n\nRun `mygrace lint --definitely-not-a-flag`.\n");
      expect(validateSkills(root).issues.map((issue) => issue.message).join("\n")).toContain('unknown flag "--definitely-not-a-flag"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
