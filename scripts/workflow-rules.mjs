import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function readArgument(name, argv = process.argv) {
  const inlinePrefix = `${name}=`;
  const inline = argv.find((argument) => argument.startsWith(inlinePrefix));
  if (inline) {
    return inline.slice(inlinePrefix.length);
  }

  const index = argv.indexOf(name);
  const value = index >= 0 ? argv[index + 1] || "" : "";
  return value.startsWith("--") ? "" : value;
}

export function listFiles(directory, { exclude = [], extension = "", rootDirectory = "" } = {}) {
  const baseDirectory = rootDirectory ? resolve(rootDirectory, directory) : directory;
  if (!existsSync(baseDirectory)) return [];
  const excluded = new Set(exclude);
  return readdirSync(baseDirectory, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = join(directory, entry.name);
    if (excluded.has(relativePath)) return [];
    if (entry.isDirectory()) return listFiles(relativePath, { exclude, extension, rootDirectory });
    return entry.isFile() && (!extension || entry.name.endsWith(extension)) ? [relativePath] : [];
  });
}

function stripYamlComment(line) {
  let quote = "";
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== "\\") quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

function unquote(value) {
  const s = value.trim();
  return s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
    ? s.slice(1, -1)
    : s;
}

function splitYamlMappingEntry(text) {
  let quote = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== "\\") quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ":") {
      const key = unquote(text.slice(0, i).trim());
      return !key || key.startsWith("- ") ? null : { key, value: text.slice(i + 1).trim() };
    }
  }
  return null;
}

export function activeYamlLines(content) {
  return String(content)
    .split(/\r?\n/)
    .map((raw) => {
      const line = stripYamlComment(raw);
      return { indentation: line.match(/^\s*/)[0].length, text: line.trim() };
    })
    .filter((l) => l.text);
}

export function yamlScalarAtPath(content, path) {
  const parents = [];
  for (const line of activeYamlLines(content)) {
    const entry = splitYamlMappingEntry(line.text);
    if (!entry) continue;
    while (parents.at(-1)?.indentation >= line.indentation) parents.pop();
    const cur = [...parents.map((p) => p.key), entry.key];
    if (cur.length === path.length && cur.every((k, i) => k === path[i]))
      return entry.value ? unquote(entry.value) : "";
    if (!entry.value) parents.push({ indentation: line.indentation, key: entry.key });
  }
  return "";
}

export function parseThemeMetadata(themeYaml, source = "theme.yaml") {
  const name = yamlScalarAtPath(themeYaml, ["metadata", "name"]);
  const version = yamlScalarAtPath(themeYaml, ["spec", "version"]);
  if (!name || !version) throw new Error(`Unable to read metadata.name or spec.version from ${source}`);
  return { name, version };
}

export const readThemeMetadata = (path = "theme.yaml") => parseThemeMetadata(readFileSync(path, "utf8"), path);
export const readThemePackageName = (path = "theme.yaml") => {
  const { name, version } = readThemeMetadata(path);
  return `${name}-${version}.zip`;
};

export function validateFormKitSchema(content) {
  const fields = [];
  let cur = null;
  for (const raw of String(content).split(/\r?\n/)) {
    const line = stripYamlComment(raw);
    const fk = line.match(/^(\s*)-\s+\$formkit:\s*(\S+)/);
    if (fk) {
      if (cur) fields.push(cur);
      cur = { component: unquote(fk[2]), id: "", ifExpression: "", key: "", name: "" };
      continue;
    }
    if (!cur) continue;
    for (const prop of ["id", "key", "name", "if"]) {
      const m = line.match(new RegExp(`^\\s+${prop}:\\s*(.+?)\\s*$`));
      if (m) {
        if (prop === "if") cur.ifExpression = m[1];
        else cur[prop] = unquote(m[1]);
        break;
      }
    }
  }
  if (cur) fields.push(cur);
  if (fields.length === 0) return ["至少需要一个 FormKit 字段"];

  const issues = [];
  for (const prop of ["id", "name"]) {
    const vals = fields.map((f) => f[prop]);
    if (vals.some((v) => !v)) issues.push(`每个 FormKit 字段都必须声明 ${prop}`);
    const present = vals.filter(Boolean);
    if (new Set(present).size !== present.length) issues.push(`FormKit 字段 ${prop} 不得重复`);
  }
  const keys = fields.map((f) => f.key).filter(Boolean);
  if (new Set(keys).size !== keys.length) issues.push("FormKit 字段 key 不得重复");
  const ids = new Set(fields.map((f) => f.id).filter(Boolean));
  for (const f of fields) {
    for (const m of f.ifExpression.matchAll(/\$get\(([^)]+)\)/g)) {
      const ref = unquote(m[1].trim());
      if (!ids.has(ref)) issues.push(`条件引用了不存在的 FormKit id：${ref || "空"}`);
    }
  }
  return issues;
}

export const collectActionReferences = (content) =>
  activeYamlLines(content)
    .map((l) => l.text.match(/^(?:-\s+)?uses:\s*(.+)$/)?.[1])
    .filter(Boolean)
    .map(unquote);

export const isPinnedActionReference = (ref) => ref.startsWith("./") || /^[^@\s]+@[0-9a-f]{40}$/.test(ref);

export function validateReleaseState({
  expectedCommit,
  headCommit,
  packageName,
  packageVersion,
  releaseTag,
  tagCommit,
  themeName,
  themeVersion,
}) {
  const errors = [];
  if (!SEMVER_PATTERN.test(themeVersion || ""))
    errors.push(`Theme version is not valid semver: ${themeVersion || "missing"}`);
  if (packageName !== themeName)
    errors.push(`Package name ${packageName || "missing"} does not match theme name ${themeName || "missing"}`);
  if (packageVersion !== themeVersion)
    errors.push(
      `Package version ${packageVersion || "missing"} does not match theme version ${themeVersion || "missing"}`,
    );
  const expectedTag = `v${themeVersion}`;
  if (releaseTag !== expectedTag)
    errors.push(`Release tag ${releaseTag || "missing"} does not match theme version tag ${expectedTag}`);
  if (!headCommit || !tagCommit || headCommit !== tagCommit)
    errors.push(`Checked out commit ${headCommit || "missing"} does not match tag commit ${tagCommit || "missing"}`);
  if (expectedCommit && headCommit !== expectedCommit)
    errors.push(`Checked out commit ${headCommit || "missing"} does not match workflow event commit ${expectedCommit}`);
  return errors;
}

export function assertReleaseState(state) {
  const errors = validateReleaseState(state);
  if (errors.length > 0) throw new Error(errors.join("\n"));
}
