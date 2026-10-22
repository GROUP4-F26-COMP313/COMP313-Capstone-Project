import type { IncomingMessage } from "node:http";

export const MAX_CERTIFICATE_BYTES = 2 * 1024 * 1024;
const BODY_LIMIT = MAX_CERTIFICATE_BYTES + 256 * 1024;

export class MultipartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MultipartError";
  }
}

export interface MultipartFile {
  filename: string;
  mediaType: string;
  data: Buffer;
}

export interface ParsedMultipart {
  fields: Map<string, string>;
  file: MultipartFile | null;
}

export async function readMultipart(req: IncomingMessage): Promise<ParsedMultipart> {
  const header = req.headers["content-type"];
  const contentType = Array.isArray(header) ? (header[0] ?? "") : (header ?? "");
  const boundary = boundaryOf(contentType);
  if (!boundary) {
    throw new MultipartError("Certificate upload must be multipart form data.");
  }
  const body = await readLimited(req, BODY_LIMIT);
  return parseMultipart(body, boundary);
}

export function storedFilename(value: string): string {
  const base = value.split(/[/\\]/).pop()?.replace(/[\u0000-\u001f]/g, "").trim() ?? "";
  return base.slice(0, 255);
}

export function parseMultipart(body: Buffer, boundary: string): ParsedMultipart {
  const delimiter = Buffer.from(`--${boundary}`);
  const fields = new Map<string, string>();
  let file: MultipartFile | null = null;
  let at = indexOfBoundary(body, delimiter, 0);
  if (at < 0) {
    throw new MultipartError("Certificate upload must be multipart form data.");
  }
  while (at >= 0) {
    let cursor = at + delimiter.length;
    if (body[cursor] === 45 && body[cursor + 1] === 45) {
      break;
    }
    if (body[cursor] === 13 && body[cursor + 1] === 10) {
      cursor += 2;
    } else if (body[cursor] === 10) {
      cursor += 1;
    }
    const next = indexOfBoundary(body, delimiter, cursor);
    if (next < 0) {
      break;
    }
    let partEnd = next;
    if (partEnd >= 2 && body[partEnd - 2] === 13 && body[partEnd - 1] === 10) {
      partEnd -= 2;
    } else if (partEnd >= 1 && body[partEnd - 1] === 10) {
      partEnd -= 1;
    }
    const raw = body.subarray(cursor, partEnd);
    const separated = splitHeaders(raw);
    if (separated) {
      const disposition = headerValue(separated.headers, "content-disposition") ?? "";
      const name = headerParam(disposition, "name");
      const filename = filenameParam(disposition);
      if (name === "file" && filename !== null) {
        const media =
          (headerValue(separated.headers, "content-type") ?? "application/octet-stream")
            .split(";")[0]
            ?.trim()
            .toLowerCase() || "application/octet-stream";
        file ??= {
          filename,
          mediaType: media,
          data: Buffer.from(separated.content),
        };
      } else if (name && !fields.has(name)) {
        fields.set(name, separated.content.toString("utf8").trim());
      }
    }
    at = next;
  }
  return { fields, file };
}

async function readLimited(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > limit) {
      throw new MultipartError("Certificate file must be at most 2 MB.");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function boundaryOf(contentType: string): string | null {
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return null;
  }
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const value = (match?.[1] ?? match?.[2])?.trim();
  return value || null;
}

function indexOfBoundary(body: Buffer, delimiter: Buffer, from: number): number {
  let index = from;
  while (index < body.length) {
    const found = body.indexOf(delimiter, index);
    if (found < 0) {
      return -1;
    }
    if (found === 0 || body[found - 1] === 10) {
      return found;
    }
    index = found + 1;
  }
  return -1;
}

function splitHeaders(raw: Buffer): { headers: string; content: Buffer } | null {
  const crlf = raw.indexOf(Buffer.from("\r\n\r\n"));
  if (crlf >= 0) {
    return { headers: raw.subarray(0, crlf).toString("utf8"), content: raw.subarray(crlf + 4) };
  }
  const lf = raw.indexOf(Buffer.from("\n\n"));
  if (lf >= 0) {
    return { headers: raw.subarray(0, lf).toString("utf8"), content: raw.subarray(lf + 2) };
  }
  return null;
}

function headerValue(headers: string, name: string): string | null {
  const prefix = `${name.toLowerCase()}:`;
  for (const line of headers.split(/\r?\n/)) {
    if (line.toLowerCase().startsWith(prefix)) {
      return line.slice(prefix.length).trim();
    }
  }
  return null;
}

function headerParam(header: string, key: string): string | null {
  const quoted = new RegExp(`${key}\\s*=\\s*"([^"]*)"`, "i").exec(header);
  if (quoted) {
    return quoted[1];
  }
  const bare = new RegExp(`${key}\\s*=\\s*([^;\\s]+)`, "i").exec(header);
  return bare ? bare[1] : null;
}

function filenameParam(header: string): string | null {
  const extended = /filename\*\s*=\s*[^']*''([^;]+)/i.exec(header);
  if (extended) {
    const encoded = extended[1].trim().replace(/^"|"$/g, "");
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }
  return headerParam(header, "filename");
}
