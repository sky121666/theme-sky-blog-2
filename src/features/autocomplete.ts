import { getCurrentIndexPageContent, getDirectoryContent, normalizePath, resolvePath } from "../common/virtual-fs.ts";
import { getCommandNameSuggestions, supportsPathCompletion } from "./commands.ts";

export function getSuggestions(input: string, currentPath: string, isPost?: boolean): string[] {
  const space = input.indexOf(" ");
  if (space === -1) return getCommandNameSuggestions(input.toLowerCase(), isPost);

  const command = input.slice(0, space).toLowerCase();
  if (!supportsPathCompletion(command)) return [];

  const rawArg = input.slice(space + 1);
  const slash = rawArg.lastIndexOf("/");
  const dirPart = slash >= 0 ? rawArg.slice(0, slash + 1) : "";
  const fileLower = (slash >= 0 ? rawArg.slice(slash + 1) : rawArg).toLowerCase();
  const lookupPath = dirPart ? resolvePath(dirPart, currentPath) : normalizePath(currentPath);
  const rawContent = getDirectoryContent(lookupPath);
  if (!rawContent) return [];

  const dirContent =
    !dirPart && lookupPath === "~/blog" && window.haloData?.pageType === "index"
      ? [
          ...rawContent.filter((i) => i.type === "dir"),
          ...getCurrentIndexPageContent().filter((i) => i.type === "file"),
        ]
      : rawContent;

  const candidates = dirContent
    .filter((item) => (item.slug || item.name).toLowerCase().startsWith(fileLower))
    .map((item) => `${command} ${dirPart}${item.slug || item.name}${item.type === "dir" ? "/" : ""}`);

  if (!dirPart && "..".startsWith(fileLower)) candidates.push(`${command} ../`);
  if (!dirPart && "~".startsWith(fileLower)) candidates.push(`${command} ~/`);
  return candidates;
}
