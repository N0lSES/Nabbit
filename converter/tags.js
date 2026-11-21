// Keeping tags and cover art when converting audio.
// ffmpeg copies a file's global tags by default, but:
//  - OGG / Opus keep their tags on the audio stream, so converting from them lost everything;
//  - "-vn" (audio outputs) dropped the embedded cover picture;
//  - OGG / Opus can't hold a picture stream: the cover goes in a METADATA_BLOCK_PICTURE tag, which
//    is far too long for a command line, so it's written to an ffmetadata file instead.
const fs = require('fs');

const STREAM_TAG_INPUTS = ['ogg', 'oga', 'opus', 'spx'];
const COVER_STREAM_OUTPUTS = ['mp3', 'flac']; // a picture stream marked as the cover
const VORBIS_OUTPUTS = ['ogg'];               // tags on the stream, cover as METADATA_BLOCK_PICTURE

/**
 * ffmpeg arguments (instead of "-vn") for an audio output that keep the tags and, where the format
 * can hold one, the cover.
 * info: { cover: { index, codec } | null, tagsOnStream: bool }, metaFile: ffmetadata file (OGG output)
 */
function audioKeepArgs(outputType, info = {}, metaFile = null) {
  const fromStream = !!info.tagsOnStream;
  const tags = ['-map_metadata', fromStream ? '0:s:a:0' : '0'];
  if (VORBIS_OUTPUTS.includes(outputType)) {
    // Input 1 is the ffmetadata file with every tag (+ the cover) when there's a cover; else copy the tags.
    if (metaFile) return { pre: [], inputs: ['-f', 'ffmetadata', '-i', metaFile], args: ['-map', '0:a:0', '-map_metadata:s:a:0', '1'] };
    return { pre: [], inputs: [], args: ['-map', '0:a:0', ...tags, '-map_metadata:s:a:0', fromStream ? '0:s:a:0' : '0'] };
  }
  if (info.cover && COVER_STREAM_OUTPUTS.includes(outputType)) {
    const copyable = ['mjpeg', 'png'].includes(info.cover.codec);
    return { pre: [], inputs: [], args: ['-map', '0:a:0', '-map', `0:${info.cover.index}`, ...tags,
      '-c:v', copyable ? 'copy' : 'mjpeg', '-disposition:v:0', 'attached_pic',
      '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)'] };
  }
  return { pre: [], inputs: [], args: ['-vn', '-map', '0:a:0', ...tags] };
}

// ffmetadata text: special characters are escaped with a backslash.
const esc = (s) => String(s).replace(/[\\=;#\n]/g, (c) => `\\${c}`);
function ffmetadata(tags) {
  const lines = [';FFMETADATA1'];
  for (const [k, v] of Object.entries(tags)) if (v != null && v !== '') lines.push(`${esc(k)}=${esc(v)}`);
  return `${lines.join('\n')}\n`;
}
function writeFfmetadata(file, tags) {
  fs.writeFileSync(file, ffmetadata(tags), 'utf8');
  return file;
}

module.exports = { STREAM_TAG_INPUTS, audioKeepArgs, ffmetadata, writeFfmetadata };
