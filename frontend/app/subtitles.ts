/** Browser-only extraction. No media bytes leave the tab. */
export async function subtitles(file: File) {
  if (file.size > 256 * 1024 * 1024)
    throw Error("视频超过 256 MB，请导入对应的字幕文件。");
  const { createFile, MP4BoxBuffer } = await import("mp4box");
  const mp4 = createFile(),
    lines: string[] = [];
  const decode = new TextDecoder();
  mp4.onReady = (info) => {
    const track = info.tracks.find(
      (t) => t.codec === "tx3g" || t.codec === "text",
    );
    if (!track) return;
    mp4.setExtractionOptions(track.id, undefined, { nbSamples: 100 });
    mp4.start();
  };
  mp4.onSamples = (_id, _u, samples) => {
    for (const { cts, timescale, duration, data } of samples) {
      if (!data || data.length < 3) continue;
      const n = data[0] * 256 + data[1];
      if (!n || n > data.length - 2) continue;
      const bytes = data.subarray(2, 2 + n);
      const decoder =
        bytes[0] === 254 && bytes[1] === 255
          ? new TextDecoder("utf-16be")
          : bytes[0] === 255 && bytes[1] === 254
            ? new TextDecoder("utf-16le")
            : decode;
      const t = decoder.decode(bytes).trim();
      if (t)
        lines.push(
          "[" +
            (cts / timescale).toFixed(1) +
            "–" +
            ((cts + duration) / timescale).toFixed(1) +
            "s] " +
            t,
        );
    }
  };
  mp4.appendBuffer(
    MP4BoxBuffer.fromArrayBuffer(await file.arrayBuffer(), 0),
    true,
  );
  mp4.flush();
  if (!lines.length)
    throw Error(
      "没有读到可提取的文本字幕轨。请导入 SRT、VTT 或直接粘贴字幕。视频和音频均未上传。",
    );
  return lines.join("\n");
}
