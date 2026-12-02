import JSZip from "jszip";
import { attachmentSchema, archiveLimit, documentLimit, externalArchiveEntryLimit, externalReferenceExtensions, type SubmissionAttachment } from "@/domain/external-submission";

const documentExtensions = new Set<string>(externalReferenceExtensions);
const expansionLimit = 32 * 1024 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });
const extension = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";
const invalid = () => new Error("INVALID_FILE");

function boundedEntry(entry: JSZip.JSZipObject, limit: number) {
  return new Promise<Buffer>((resolve, reject) => {
    // JSZip 3.10 exposes the stream method but omits it from JSZipObject types.
    const file = entry as JSZip.JSZipObject & { internalStream(type: "uint8array"): JSZip.JSZipStreamHelper<Uint8Array> };
    const stream = file.internalStream("uint8array");
    let total = 0;
    const chunks: Uint8Array[] = [];
    stream.on("data", (chunk: Uint8Array) => {
      total += chunk.length;
      if (total > limit) {
        stream.pause();
        reject(invalid());
        return;
      }
      chunks.push(chunk);
    });
    stream.on("error", () => reject(invalid()));
    stream.on("end", () => resolve(Buffer.concat(chunks, total)));
    stream.resume();
  });
}

async function checkArchive(data: Buffer, docx: boolean) {
  // Cap the directory before invoking JSZip. Reject ZIP64, multi-volume and
  // archives with trailing data. Limit actual inflated bytes independently.
  let end = -1;
  for (let offset = data.length - 22; offset >= Math.max(0, data.length - 65557); offset--) {
    if (data.readUInt32LE(offset) === 0x06054b50 && offset + 22 + data.readUInt16LE(offset + 20) === data.length) {
      end = offset;
      break;
    }
  }
  if (end < 0 || data.readUInt32LE(0) !== 0x04034b50 || data.readUInt32LE(end + 4) !== 0) throw invalid();
  const count = data.readUInt16LE(end + 10);
  if (!docx && count > externalArchiveEntryLimit) throw new Error("REFERENCE_FILE_COUNT_EXCEEDED");
  if (!count || count > 200 || data.readUInt16LE(end + 8) !== count) throw invalid();
  let offset = data.readUInt32LE(end + 16);
  if (offset + data.readUInt32LE(end + 12) !== end) throw invalid();
  let declaredBytes = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || data.readUInt32LE(offset) !== 0x02014b50 || (data.readUInt16LE(offset + 8) & 0x2041)) throw invalid();
    const unpackedBytes = data.readUInt32LE(offset + 24);
    declaredBytes += unpackedBytes;
    if (unpackedBytes > documentLimit || declaredBytes > expansionLimit) throw invalid();
    const mode = data.readUInt32LE(offset + 38) >>> 16;
    if ((mode & 0xf000) === 0xa000) throw invalid();
    offset += 46 + data.readUInt16LE(offset + 28) + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32);
  }
  if (offset !== end) throw invalid();
  const archive = await JSZip.loadAsync(data, { createFolders: false });
  const entries = Object.values(archive.files);
  if (entries.length !== count) throw invalid();
  if (docx && (!archive.file("[Content_Types].xml") || !archive.file("word/document.xml"))) throw invalid();
  let remaining = expansionLimit;
  // Preserve the original archive, and validate only documents the intake can read.
  for (const entry of entries) {
    if ((entry.unsafeOriginalName ?? entry.name) !== entry.name || /[\\:\x00-\x1f]/.test(entry.name)) throw invalid();
    if (entry.dir) continue;
    const suffix = extension(entry.name);
    if (docx && (!/^(xml|rels|png|jpe?g|gif|bmp|tiff?|webp|wmf|emf)$/i.test(suffix) || /(?:vba|activex|embeddings)/i.test(entry.name))) throw invalid();
    if (!docx && !documentExtensions.has(suffix)) continue;
    const body = await boundedEntry(entry, Math.min(remaining, documentLimit));
    remaining -= body.length;
    if (!docx) {
      // Supported members are checked before the original can be stored.
      await checkDocument(suffix, body);
    }
  }

}

async function checkDocument(type: string, content: Buffer) {
  if (!content.length || content.length > documentLimit) throw invalid();
  if (type === "txt") {
    const text = decoder.decode(content);
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text) || !text.trim()) throw invalid();
  } else if (type === "pdf") {
    if (!/^%PDF-\d\.\d/.test(content.subarray(0, 16).toString("ascii")) ||
      !/%%EOF\s*$/.test(content.subarray(-1024).toString("latin1"))) throw invalid();
  } else if (type === "docx") {
    await checkArchive(content, true);
  } else {
    throw invalid();
  }
}

export async function validateSubmissionFile(file: File, kind: SubmissionAttachment["kind"]) {
  const name = file.name.trim();
  if (/[\/\\:\x00-\x1f]/.test(name) || !file.size || file.size > (kind === "letter" ? documentLimit : archiveLimit)) throw invalid();
  const info = attachmentSchema.parse({ kind, name, bytes: file.size });
  const bytes = Buffer.from(await file.arrayBuffer());
  if (kind === "letter") await checkDocument(extension(name), bytes);
  else {
    if (extension(name) !== "zip") throw invalid();
    await checkArchive(bytes, false);
  }
  return info;
}
