import { File, FileCode2, FileJson, FileText, FileType, Folder, FolderOpen, Hash } from "lucide-react";
import { languageFromName } from "@codesync/shared";

export function FileIcon({ name, kind, open, className = "size-4" }: { name: string; kind: "file" | "folder"; open?: boolean; className?: string }) {
  if (kind === "folder") return open ? <FolderOpen className={`${className} text-[#8fa3c7]`} /> : <Folder className={`${className} text-[#8fa3c7]`} />;
  const lang = languageFromName(name);
  switch (lang) {
    case "javascript": return <FileCode2 className={`${className} text-[#f5d76e]`} />;
    case "typescript": return <FileCode2 className={`${className} text-[#5cb8ff]`} />;
    case "python": return <FileCode2 className={`${className} text-[#7cc6a4]`} />;
    case "html": return <FileType className={`${className} text-[#f29a6d]`} />;
    case "css": return <Hash className={`${className} text-[#a597ff]`} />;
    case "json": return <FileJson className={`${className} text-[#f5b94a]`} />;
    case "markdown": return <FileText className={`${className} text-[#9aa3b5]`} />;
    default: return <File className={`${className} text-muted-foreground`} />;
  }
}
