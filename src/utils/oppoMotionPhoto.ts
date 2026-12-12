// OPPO container fields and APP marker layout cross-checked with
// https://github.com/Young-Spark/oppo-live-photo-maker (MIT, Copyright 2026 Young).

export interface OppoMotionPhoto {
  videoStart: number;
  presentationTimestampUs: number;
}

const XMP_HEADER = 'http://ns.adobe.com/xap/1.0/\0';
const OPPO_NS = 'http://ns.oplus.com/photos/1.0/camera/';
const CAMERA_NS = 'http://ns.google.com/photos/1.0/camera/';
const RDF_NS = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getXmpProperty(doc: Document, ns: string, name: string): string | null {
  for (const element of doc.getElementsByTagNameNS(RDF_NS, 'Description')) {
    const value = element.getAttributeNS(ns, name);
    if (value !== null) return value;
  }
  return doc.getElementsByTagNameNS(ns, name).item(0)?.textContent?.trim() ?? null;
}

async function readMainXmp(file: Blob): Promise<Document | null> {
  // Metadata lives in JPEG APP segments before the start of the image scan.
  const head = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
  if (head[0] !== 0xff || head[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= head.length && head[offset] === 0xff) {
    while (head[offset + 1] === 0xff) offset++;
    const marker = head[offset + 1];
    if (marker === 0xda || marker === 0xd9 || offset + 4 > head.length) break;
    const length = head[offset + 2] * 256 + head[offset + 3];
    const end = offset + 2 + length;
    if (length < 2 || end > head.length) break;
    if (marker === 0xe1 && decoder.decode(head.subarray(offset + 4, offset + 4 + XMP_HEADER.length)) === XMP_HEADER) {
      return new DOMParser().parseFromString(
        decoder.decode(head.subarray(offset + 4 + XMP_HEADER.length, end)).trim(),
        'application/xml',
      );
    }
    offset = end;
  }
  return null;
}

async function hasCompleteMp4(clip: Blob): Promise<boolean> {
  // Validate box boundaries without loading or decoding the video frames.
  let offset = 0;
  let foundMetadata = false;
  let foundMedia = false;
  for (let count = 0; offset < clip.size && count < 128; count++) {
    const header = await clip.slice(offset, offset + 16).arrayBuffer();
    if (header.byteLength < 8) return false;
    const box = new DataView(header);
    const type = decoder.decode(header.slice(4, 8));
    if (offset === 0 && type !== 'ftyp') return false;
    let size = box.getUint32(0);
    let headerSize = 8;
    if (size === 1) {
      if (header.byteLength < 16) return false;
      size = Number(box.getBigUint64(8));
      headerSize = 16;
    } else if (size === 0) {
      size = clip.size - offset;
    }
    if (!Number.isSafeInteger(size) || size < headerSize || size > clip.size - offset) return false;
    if (type === 'moov') foundMetadata = true;
    if (type === 'mdat' && size > headerSize) foundMedia = true;
    offset += size;
  }
  return offset === clip.size && foundMetadata && foundMedia;
}

export async function detectOppoMotionPhoto(file: File): Promise<OppoMotionPhoto | 'unsupported' | null> {
  const doc = await readMainXmp(file);
  if (!doc?.documentElement || doc.querySelector('parsererror')) return null;
  const version = getXmpProperty(doc, OPPO_NS, 'OLivePhotoVersion');
  const owner = getXmpProperty(doc, OPPO_NS, 'MotionPhotoOwner');
  const motion = getXmpProperty(doc, CAMERA_NS, 'MotionPhoto') ?? getXmpProperty(doc, CAMERA_NS, 'MicroVideo');
  if (version === null && owner === null && motion !== '1') return null;
  if (version !== '2' || (owner !== null && owner !== 'oplus')) return 'unsupported';
  const videoLength = Number(getXmpProperty(doc, OPPO_NS, 'VideoLength'));
  const videoStart = file.size - videoLength;
  if (!Number.isSafeInteger(videoLength) || videoLength <= 0 || videoStart < 4 ||
      !(await hasCompleteMp4(file.slice(videoStart)))) return 'unsupported';

  const timestamp = Number(
    getXmpProperty(doc, OPPO_NS, 'MotionPhotoPrimaryPresentationTimestampUs') ??
    getXmpProperty(doc, CAMERA_NS, 'MotionPhotoPresentationTimestampUs') ?? 0,
  );
  return {
    videoStart,
    presentationTimestampUs: Number.isSafeInteger(timestamp) && timestamp >= -1 ? timestamp : 0,
  };
}

function jpegSegment(marker: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const segment = new Uint8Array(4 + body.length);
  segment.set([0xff, marker]);
  new DataView(segment.buffer).setUint16(2, body.length + 2);
  segment.set(body, 4);
  return segment;
}

function exifSegment() {
  // Minimal EXIF for ColorOS recognition. The baked cover already has the correct orientation.
  const data = new Uint8Array(6 + 44 + 21);
  data.set(encoder.encode('Exif\0\0'));
  const tiff = new DataView(data.buffer, 6);
  tiff.setUint32(0, 0x49492a00);
  tiff.setUint32(4, 8, true);
  tiff.setUint16(8, 1, true);
  tiff.setUint16(10, 0x8769, true);
  tiff.setUint16(12, 4, true);
  tiff.setUint32(14, 1, true);
  tiff.setUint32(18, 26, true);
  tiff.setUint16(26, 1, true);
  tiff.setUint16(28, 0x9286, true);
  tiff.setUint16(30, 7, true);
  tiff.setUint32(32, 21, true);
  tiff.setUint32(36, 44, true);
  data.set(encoder.encode('ASCII\0\0\0Oplus_8388608'), 6 + 44);
  return jpegSegment(0xe1, data);
}

function mpfSegment(imageSize: number) {
  const body = new Uint8Array(4 + 66);
  body.set(encoder.encode('MPF\0'));
  const tiff = new DataView(body.buffer, 4);
  tiff.setUint32(0, 0x4d4d002a);
  tiff.setUint32(4, 8);
  tiff.setUint16(8, 3);
  tiff.setUint16(10, 0xb000);
  tiff.setUint16(12, 7);
  tiff.setUint32(14, 4);
  tiff.setUint32(18, 0x30313030);
  tiff.setUint16(22, 0xb001);
  tiff.setUint16(24, 4);
  tiff.setUint32(26, 1);
  tiff.setUint32(30, 1);
  tiff.setUint16(34, 0xb002);
  tiff.setUint16(36, 7);
  tiff.setUint32(38, 16);
  tiff.setUint32(42, 50);
  tiff.setUint32(50, 0x00030000);
  tiff.setUint32(54, imageSize);
  return jpegSegment(0xe2, body);
}

export async function rebuildOppoMotionPhoto(cover: Blob, original: File, motion: OppoMotionPhoto): Promise<Blob> {
  const video = original.slice(motion.videoStart);
  const timestamp = motion.presentationTimestampUs;
  const xmp = jpegSegment(0xe1, encoder.encode(XMP_HEADER +
    `<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="${RDF_NS}">
    <rdf:Description rdf:about="" xmlns:GCamera="${CAMERA_NS}" xmlns:OpCamera="${OPPO_NS}"
      xmlns:Container="http://ns.google.com/photos/1.0/container/"
      xmlns:Item="http://ns.google.com/photos/1.0/container/item/"
      GCamera:MotionPhoto="1" GCamera:MotionPhotoVersion="1" GCamera:MotionPhotoPresentationTimestampUs="${timestamp}"
      OpCamera:MotionPhotoOwner="oplus" OpCamera:OLivePhotoVersion="2" OpCamera:MotionPhotoFeatureFlag="1"
      OpCamera:MotionPhotoPrimaryPresentationTimestampUs="${timestamp}" OpCamera:VideoLength="${video.size}">
      <Container:Directory><rdf:Seq>
        <rdf:li rdf:parseType="Resource"><Container:Item rdf:parseType="Resource">
          <Item:Mime>image/jpeg</Item:Mime><Item:Semantic>Primary</Item:Semantic><Item:Length>0</Item:Length><Item:Padding>0</Item:Padding>
        </Container:Item></rdf:li>
        <rdf:li rdf:parseType="Resource"><Container:Item rdf:parseType="Resource">
          <Item:Mime>video/mp4</Item:Mime><Item:Semantic>MotionPhoto</Item:Semantic><Item:Length>${video.size}</Item:Length><Item:Padding>0</Item:Padding>
        </Container:Item></rdf:li>
      </rdf:Seq></Container:Directory>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>`));
  // Put the new metadata after the Canvas-generated JFIF APP0 if one is present.
  const header = new Uint8Array(await cover.slice(0, 6).arrayBuffer());
  if (cover.type !== 'image/jpeg' || header[0] !== 0xff || header[1] !== 0xd8) {
    throw new Error('实况封面生成失败');
  }
  const offset = header[2] === 0xff && header[3] === 0xe0 ? 4 + header[4] * 256 + header[5] : 2;
  const exif = exifSegment();
  const mpf = mpfSegment(cover.size + exif.length + xmp.length + mpfSegment(0).length);
  return new Blob([cover.slice(0, offset), exif, xmp, mpf, cover.slice(offset), video], { type: 'image/jpeg' });
}
