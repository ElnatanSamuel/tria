import {desktopPaste} from "./desktop.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { attach } from "../agents/engines.mjs";
let spool;
const owned = new Set();
process.on("exit", () => {
  discard();
  if (spool) fs.rmSync(spool, { force: true, recursive: true });
});
export function discard(files) {
  for (const f of files ? files.map((x) => x.f) : [...owned])
    if (owned.has(f)) {
      fs.rmSync(f, { force: true });
      owned.delete(f);
    }
}
export function receive(file) {
  const item = attach(file);
  owned.add(item.f);
  return item;
}
export function paste(allowText = false) {

  spool ||= fs.mkdtempSync(path.join(os.tmpdir(), "tria-paste-"));
  const file = path.join(spool, "clipboard-" + Date.now() + ".png");
  if(process.platform!=="darwin"){
    const data=desktopPaste(allowText);
    if(typeof data==="string")return data;
    fs.writeFileSync(file,data,{mode:0o600,flag:"wx"});
    try{return receive(file)}catch(e){fs.rmSync(file,{force:true});throw e}
  }
  const script = `ObjC.import('AppKit')
 function run(args){
 const pb=$.NSPasteboard.generalPasteboard
 const files=pb.propertyListForType($.NSFilenamesPboardType)
 if(files && files.count>0){
  const p=ObjC.unwrap(files.objectAtIndex(0))
  if(/\\.(png|jpe?g|gif|webp|mp3|wav|m4a|aac|flac|ogg)$/i.test(p))return "FILE:"+p
 }
 const png=pb.dataForType("public.png")
 if(png && png.writeToFileAtomically(args[0],true))return "SAVED"
 if(args[1]==="text" && !pb.dataForType("public.tiff")){
   const text=pb.stringForType("public.utf8-plain-text")
   if(text) return "TEXT:"+JSON.stringify(ObjC.unwrap(text))
 }
 const img=$.NSImage.alloc.initWithPasteboard(pb)
 if(!img || !img.isValid)throw Error("Copy an image first.")
 const tiff=img.TIFFRepresentation
 if(!tiff)throw Error("Copy an image first.")
 const rep=$.NSBitmapImageRep.imageRepWithData(tiff)
 if(!rep)throw Error("Cannot decode clipboard image.")
 const data=rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG,$.NSDictionary.dictionary)
 if(!data || !data.writeToFileAtomically(args[0],true))throw Error("Cannot save image")
 return "SAVED"
 }`;
  const out = execFileSync(
    "/usr/bin/osascript",
    ["-l", "JavaScript", "-e", script, file, allowText ? "text" : "image"],
    {
      encoding: "utf8",
      timeout: 10000,
      stdio: ["ignore", "pipe", "pipe"],
    },
  ).trim();
  if (allowText && out.startsWith("TEXT:")) return JSON.parse(out.slice(5));
  if (out.startsWith("FILE:")) return attach(out.slice(5));
  return receive(file);
}
export function forAgent(a, files) {
  if (!["gemini", "agy"].includes(a)) return files;
  return files.map((x) => {
    if (!owned.has(x.f)) return x;
    const dir = path.resolve(".tria", "tmp");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const expected = path.join(fs.realpathSync("."), ".tria", "tmp");
    if (fs.realpathSync(dir) !== expected)
      throw Error("Refusing to stage media through a symlinked .tria/tmp directory.");
    const ext = path.extname(x.f) || ".png";
    const f = path.join(dir, "tria-paste-" + crypto.randomUUID() + ext);
    fs.copyFileSync(x.f, f, fs.constants.COPYFILE_EXCL);
    owned.add(f);
    return { ...x, f };
  });
}
