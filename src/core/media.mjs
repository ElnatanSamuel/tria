import {desktopPaste} from "./desktop.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {readDoc} from "./tools.mjs";
import { attach } from "../agents/engines.mjs";
export const MAX_ATTACHMENTS = 10;
export const MAX_IMAGE_EDGE = 1568;

let spool;
const owned = new Set();
process.on("exit", () => {
  discard();
  if (spool) fs.rmSync(spool, { force: true, recursive: true });
});

function imageDimensions(file) {
  if (process.platform !== "darwin") return null;
  try {
    const out = execFileSync(
      "/usr/bin/sips",
      ["-g", "pixelWidth", "-g", "pixelHeight", file],
      { encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"] },
    );
    const w = Number(out.match(/pixelWidth:\s*(\d+)/)?.[1] || 0);
    const h = Number(out.match(/pixelHeight:\s*(\d+)/)?.[1] || 0);
    return w > 0 && h > 0 ? { w, h } : null;
  } catch {
    return null;
  }
}

/**
 * Downscales oversized raster images (>1568px long edge) into a temp copy on
 * macOS so Retina/4K screenshots use fewer vision tokens without touching
 * the user's original file on disk.
 */
function optimizeRaster(file, inPlace = false) {
  if (process.platform !== "darwin" || !/\.(png|jpe?g|webp)$/i.test(file))
    return file;
  try {
    if (fs.statSync(file).size < 250000) return file;
  } catch {
    return file;
  }
  const dims = imageDimensions(file);
  if (!dims || Math.max(dims.w, dims.h) <= MAX_IMAGE_EDGE) return file;
  let target = file;
  if (!inPlace) {
    spool ||= fs.mkdtempSync(path.join(os.tmpdir(), "tria-paste-"));
    const ext = path.extname(file) || ".png";
    target = path.join(spool, "opt-" + crypto.randomUUID() + ext);
    fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
  }
  try {
    execFileSync("/usr/bin/sips", ["-Z", String(MAX_IMAGE_EDGE), target], {
      timeout: 5000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    if (!inPlace) owned.add(target);
    return target;
  } catch {
    if (!inPlace) fs.rmSync(target, { force: true });
    return file;
  }
}
export function discard(files) {
  for (const f of files ? files.map((x) => x.f) : [...owned])
    if (owned.has(f)) {
      fs.rmSync(f, { force: true });
      owned.delete(f);
      const dir = path.dirname(f);
      if (path.basename(dir).startsWith("tria-rec-")) {
        try { fs.rmdirSync(dir); } catch {}
      }
    }
}
export function receive(file) {
  const optimized = optimizeRaster(file, true);
  const item = attach(optimized);
  owned.add(item.f);
  return item;
}
export function stageAttachment(file) {
  const item = attach(file);
  const optimized = optimizeRaster(item.f, false);
  return optimized === item.f ? item : { ...item, f: optimized };
}
export function desktopAttachment(file){
  if(typeof file!=="string"||!path.isAbsolute(file))throw Error("Choose a local file.");
  if(/\.(png|jpe?g|webp|gif|mp3|m4a|wav|aac|flac|ogg)$/i.test(file)) {
    const item = attach(file);
    const optimized = optimizeRaster(item.f, false);
    return {...item, f: optimized, stage:true};
  }
  const content=readDoc(file,128000);
  if(!content||content.includes("\0")||content.includes("\ufffd"))throw Error("Choose a UTF-8 text or code file up to 128 KB, an image, or audio.");
  return {f:file,type:"text/plain",content};
}

export function pastedImage(data){
  const match=typeof data==="string"&&data.match(/^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)$/);
  if(!match||match[2].length>28000000)throw Error("Paste a PNG, JPEG, GIF or WebP up to 20 MiB.");
  spool ||= fs.mkdtempSync(path.join(os.tmpdir(), "tria-paste-"));
  const file=path.join(spool,"clipboard-"+crypto.randomUUID()+"."+match[1]);
  fs.writeFileSync(file,Buffer.from(match[2],"base64"),{mode:0o600,flag:"wx"});
  try{return receive(file)}catch(e){fs.rmSync(file,{force:true});throw e}
}
export function paste(allowText = false, run = execFileSync) {

  spool ||= fs.mkdtempSync(path.join(os.tmpdir(), "tria-paste-"));
  const file = path.join(spool, "clipboard-" + crypto.randomUUID() + ".png");
  if(process.platform!=="darwin"){
    const data=desktopPaste(allowText);
    if(typeof data==="string")return data;
    fs.writeFileSync(file,data,{mode:0o600,flag:"wx"});
    try{return receive(file)}catch(e){fs.rmSync(file,{force:true});throw e}
  }
  const script = `ObjC.import('AppKit')
 function has(v){return v && (typeof v.isNil!=='function' || !v.isNil())}
 function run(args){
 const pb=$.NSPasteboard.generalPasteboard
 const files=pb.propertyListForType($.NSFilenamesPboardType)
 if(has(files) && files.count>0){
  const p=ObjC.unwrap(files.objectAtIndex(0))
  if(p && /\\.(png|jpe?g|gif|webp|mp3|wav|m4a|aac|flac|ogg)$/i.test(p))return "FILE:"+p
 }
 const rawUrl=pb.stringForType("public.file-url")
 if(has(rawUrl) && rawUrl.length>0){
  const u=$.NSURL.URLWithString(rawUrl)
  const p=has(u) ? ObjC.unwrap(u.path) : ""
  if(p && /\\.(png|jpe?g|gif|webp|mp3|wav|m4a|aac|flac|ogg)$/i.test(p))return "FILE:"+p
 }
 const png=pb.dataForType("public.png")
 if(has(png) && png.length>0 && png.writeToFileAtomically(args[0],true))return "SAVED"
 const tiffData=pb.dataForType("public.tiff")
 if(args[1]==="text" && !(has(tiffData) && tiffData.length>0)){
   const rawText=pb.stringForType("public.utf8-plain-text")
   const text=has(rawText) ? ObjC.unwrap(rawText) : ""
   if(text.length>0) return "TEXT:"+JSON.stringify(text)
 }
 const img=$.NSImage.alloc.initWithPasteboard(pb)
 if(!has(img) || !img.isValid)return "EMPTY"
 const tiff=img.TIFFRepresentation
 if(!has(tiff) || !(tiff.length>0))return "EMPTY"
 const rep=$.NSBitmapImageRep.imageRepWithData(tiff)
 if(!has(rep))throw Error("Cannot decode clipboard image.")
 const data=rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG,$.NSDictionary.dictionary)
 if(!has(data) || !data.writeToFileAtomically(args[0],true))throw Error("Cannot save image")
 return "SAVED"
 }`;
  let out;
  try {
    out = run(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", script, file, allowText ? "text" : "image"],
      {
        encoding: "utf8",
        timeout: 10000,
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).trim();
  } catch (err) {
    const detail = String(err?.stderr || err?.message || "").trim().slice(0, 160);
    throw Error(
      "macOS could not read this clipboard image" +
        (detail ? " (" + detail + ")" : "") +
        ". Copy it again or choose a file with Ctrl+A.",
    );
  }
  if (out === "EMPTY") throw Error("Copy an image first.");
  if (allowText && out.startsWith("TEXT:")) return JSON.parse(out.slice(5));
  if (out.startsWith("FILE:")) return attach(out.slice(5));
  return receive(file);
}
export function forAgent(a, files) {
  if (!["gemini", "agy"].includes(a)) return files;
  return files.map((x) => {
    const rel=path.relative(process.cwd(),x.f);
    if (!owned.has(x.f)&&(!x.stage||(!path.isAbsolute(rel)&&!rel.startsWith(".."+path.sep))))return x;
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
