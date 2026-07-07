from pathlib import Path
import json
import re
import subprocess


SKILL_ROOT = Path(r"C:\Users\user\projects\place\src\codex\codex_output\skills")
PLUGIN_PARENT = Path(r"C:\Users\user\plugins")
CACHEBUSTER = r"C:\Users\user\.codex\skills\.system\plugin-creator\scripts\update_plugin_cachebuster.py"


def description_from_skill(skill_md: str, name: str) -> str:
    match = re.search(r"^description:\s*(.+)$", skill_md, flags=re.MULTILINE)
    return match.group(1).strip() if match else f"Use the {name} skill."


def display_name(name: str) -> str:
    return " ".join(part.capitalize() for part in name.split("-"))


def main() -> None:
    names = [path.name for path in SKILL_ROOT.iterdir() if path.is_dir()]
    for name in names:
        skill_md = (SKILL_ROOT / name / "SKILL.md").read_text(encoding="utf-8-sig")
        desc = description_from_skill(skill_md, name)
        display = display_name(name)
        plugin_root = PLUGIN_PARENT / name

        plugin_json_path = plugin_root / ".codex-plugin" / "plugin.json"
        plugin_json = json.loads(plugin_json_path.read_text(encoding="utf-8-sig"))
        plugin_json["description"] = desc
        interface = plugin_json.setdefault("interface", {})
        interface["displayName"] = display
        interface["shortDescription"] = desc
        interface["longDescription"] = (
            f"Adds the /{name} slash command and the matching local Codex skill."
        )
        interface["defaultPrompt"] = [f"/{name} "]
        plugin_json_path.write_text(
            json.dumps(plugin_json, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

        command_path = plugin_root / "commands" / f"{name}.md"
        command_text = f"""---
description: "{desc.replace('"', '\\"')}"
argument-hint: [instructions]
---

# {display}

The user invoked this command with: $ARGUMENTS

## Instructions

Use the `{name}` skill in this plugin:

1. Read `skills/{name}/SKILL.md`.
2. Treat `$ARGUMENTS` as the concrete user request or target.
3. Follow the skill workflow and load referenced files only when needed.
4. If `$ARGUMENTS` is empty and the task cannot be inferred, ask one concise question.
5. Inspect the codebase instead of asking when the answer can be discovered locally.

## Output

Give the user the result requested by the command, plus any validation or unresolved risk that matters.
"""
        command_path.write_text(command_text, encoding="utf-8")
        subprocess.run(["python", CACHEBUSTER, str(plugin_root)], check=True)

    print("\n".join(names))


if __name__ == "__main__":
    main()
