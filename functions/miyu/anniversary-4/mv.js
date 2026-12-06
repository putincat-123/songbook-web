const parts = [9000000, 9000000, 7416796];
const size = parts.reduce((total, length) => total + length, 0);

function byteRange(value) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const first = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
  const last = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return first <= last ? { first, last } : null;
}

async function sendParts(context, writer, first, last) {
  let offset = 0;
  try {
    for (const [index, length] of parts.entries()) {
      const start = Math.max(first - offset, 0);
      const end = Math.min(last - offset, length - 1);
      offset += length;
      if (start > end) continue;

      const url = new URL(`/miyu/anniversary-4/assets/next-song-mv.part-${index}.bin`, context.request.url);
      const asset = await context.env.ASSETS.fetch(new Request(url, { headers: { Range: `bytes=${start}-${end}` } }));
      if (!asset.ok) throw new Error(`Could not read MV part ${index}`);
      const bytes = new Uint8Array(await asset.arrayBuffer());
      const requested = asset.status === 206 ? bytes : bytes.subarray(start, end + 1);
      if (requested.length !== end - start + 1) throw new Error(`Incomplete MV part ${index}`);
      await writer.write(requested);
    }
    await writer.close();
  } catch (error) {
    await writer.abort(error);
  }
}

export function onRequest(context) {
  const { request } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const rangeHeader = request.method === "GET" ? request.headers.get("Range") : null;
  const range = rangeHeader ? byteRange(rangeHeader) : { first: 0, last: size - 1 };
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=3600",
    "Content-Type": "video/mp4",
  });
  if (!range) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }

  const { first, last } = range;
  const length = last - first + 1;
  headers.set("Content-Length", String(length));
  if (rangeHeader) headers.set("Content-Range", `bytes ${first}-${last}/${size}`);
  if (request.method === "HEAD") return new Response(null, { headers });

  const stream = new FixedLengthStream(length);
  context.waitUntil(sendParts(context, stream.writable.getWriter(), first, last));
  return new Response(stream.readable, { status: rangeHeader ? 206 : 200, headers });
}
