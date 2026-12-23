import { ARCHIVE, AUDIO, DOC_TARGETS, IMAGE, OFFICE, TYPES, VIDEO } from './formats';

/**
 * The tool registry. One declaration drives the option forms, the API's validation and the worker's
 * dispatch, so a control cannot exist without an engine behind it (tests/registry.test.ts checks this).
 */
export type Opt = [value: string, label: string];
export type Field = {
  key: string;
  label: string;
  type: 'select' | 'number' | 'slider' | 'text' | 'textarea' | 'password' | 'toggle' | 'colour' | 'crop' | 'file' | 'langs' | 'json';
  options?: Opt[];
  default?: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  group?: string;
  help?: string;
  placeholder?: string;
  required?: boolean;
  accept?: string[];
  /** Show only while another field has one of these values. */
  show?: [key: string, ...values: (string | boolean)[]];
};
export type Engine = 'ffmpeg' | 'libreoffice' | 'heif' | 'imagemagick' | 'python' | 'pdf2docx' | 'pyhanko' | 'qpdf' | 'poppler' | 'tesseract' | 'sevenzip' | 'chromium' | 'exiftool' | 'bgmodel';
export type Cat = 'pdf' | 'image' | 'video' | 'audio' | 'document' | 'archive' | 'ocr' | 'utility';
export type Tool = {
  id: string;
  name: string;
  cat: Cat;
  desc: string;
  icon: string;
  accept: string[] | 'any';
  /** each: one job per file. all: one job takes every file. none: makes a file from options only. */
  mode: 'each' | 'all' | 'none';
  min?: number;
  max?: number;
  needs: Engine[];
  fields: Field[];
  compress?: boolean;
  /** Used by the app itself, not listed as a tool. */
  internal?: boolean;
  /** Produces a report rather than a file. */
  report?: boolean;
};

const opts = (...v: string[]): Opt[] => v.map((x) => [x, x.toUpperCase()]);
const pages: Field = { key: 'pages', label: 'Pages', type: 'text', default: '', placeholder: 'All pages, or 1-3, 5, 8-', help: 'Leave empty for every page.' };
const pdfPw: Field = { key: 'password', label: 'PDF password', type: 'password', default: '', help: 'Only if the PDF is locked.', group: 'Locked PDF' };
const quality: Field[] = [
  { key: 'quality', label: 'Quality', type: 'select', default: 'high', options: [['original', 'Original'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low file size'], ['custom', 'Custom']] },
  { key: 'q', label: 'Custom quality', type: 'slider', min: 1, max: 100, default: 82, show: ['quality', 'custom'] },
];
const position: Opt[] = [['top-left', 'Top left'], ['top', 'Top'], ['top-right', 'Top right'], ['center', 'Centre'], ['bottom-left', 'Bottom left'], ['bottom', 'Bottom'], ['bottom-right', 'Bottom right']];
const trim: Field[] = [
  { key: 'start', label: 'Start', type: 'text', default: '', placeholder: '0:00', group: 'Trim', help: 'Seconds, m:ss or h:mm:ss.' },
  { key: 'end', label: 'End', type: 'text', default: '', placeholder: 'End of file', group: 'Trim' },
];
const watermark = (group: string): Field[] => [
  { key: 'wm', label: 'Watermark', type: 'select', default: 'none', group, options: [['none', 'None'], ['text', 'Text'], ['image', 'Image or logo']] },
  { key: 'wmText', label: 'Text', type: 'text', default: '', group, show: ['wm', 'text'] },
  { key: 'wmImage', label: 'Image', type: 'file', accept: IMAGE, group, show: ['wm', 'image'] },
  { key: 'wmPos', label: 'Position', type: 'select', default: 'bottom-right', group, options: [...position, ['tile', 'Repeat across']], show: ['wm', 'text', 'image'] },
  { key: 'wmSize', label: 'Size', type: 'slider', min: 2, max: 100, default: 25, unit: '% of width', group, show: ['wm', 'text', 'image'] },
  { key: 'wmOpacity', label: 'Opacity', type: 'slider', min: 5, max: 100, default: 50, unit: '%', group, show: ['wm', 'text', 'image'] },
  { key: 'wmColour', label: 'Text colour', type: 'colour', default: '#ffffff', group, show: ['wm', 'text'] },
];
export const IMAGE_FORMATS: Opt[] = [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WEBP'], ['avif', 'AVIF'], ['heic', 'HEIC'], ['gif', 'GIF'], ['tiff', 'TIFF'], ['bmp', 'BMP'], ['ico', 'ICO'], ['svg', 'SVG (traced)'], ['pdf', 'PDF']];

const imageFields: Field[] = [
  { key: 'format', label: 'Convert to', type: 'select', default: 'jpg', options: IMAGE_FORMATS },
  ...quality,
  { key: 'resize', label: 'Resize', type: 'select', default: 'none', group: 'Size', options: [['none', 'Keep size'], ['pixels', 'Exact pixels'], ['percent', 'Percentage'], ['longest', 'Longest side']] },
  { key: 'width', label: 'Width', type: 'number', min: 1, max: 20000, unit: 'px', group: 'Size', show: ['resize', 'pixels'] },
  { key: 'height', label: 'Height', type: 'number', min: 1, max: 20000, unit: 'px', group: 'Size', show: ['resize', 'pixels'] },
  { key: 'aspect', label: 'Keep proportions', type: 'toggle', default: true, group: 'Size', show: ['resize', 'pixels'] },
  { key: 'percent', label: 'Scale', type: 'slider', min: 1, max: 400, default: 50, unit: '%', group: 'Size', show: ['resize', 'percent'] },
  { key: 'longest', label: 'Longest side', type: 'number', min: 1, max: 20000, default: 1920, unit: 'px', group: 'Size', show: ['resize', 'longest'] },
  { key: 'dpi', label: 'DPI', type: 'number', min: 1, max: 2400, group: 'Size', help: 'Print resolution tag. For PDF and SVG input, also the rendering resolution.' },
  { key: 'crop', label: 'Crop', type: 'crop', group: 'Crop and rotate' },
  { key: 'rotate', label: 'Rotate', type: 'select', default: '0', group: 'Crop and rotate', options: [['0', 'None'], ['90', '90° right'], ['180', '180°'], ['270', '90° left']] },
  { key: 'flipH', label: 'Flip horizontally', type: 'toggle', default: false, group: 'Crop and rotate' },
  { key: 'flipV', label: 'Flip vertically', type: 'toggle', default: false, group: 'Crop and rotate' },
  { key: 'brightness', label: 'Brightness', type: 'slider', min: 0, max: 200, default: 100, unit: '%', group: 'Adjust' },
  { key: 'contrast', label: 'Contrast', type: 'slider', min: 0, max: 200, default: 100, unit: '%', group: 'Adjust' },
  { key: 'saturation', label: 'Saturation', type: 'slider', min: 0, max: 200, default: 100, unit: '%', group: 'Adjust' },
  { key: 'sharpen', label: 'Sharpness', type: 'slider', min: 0, max: 10, step: 0.5, default: 0, group: 'Adjust' },
  { key: 'blur', label: 'Blur', type: 'slider', min: 0, max: 50, step: 0.5, default: 0, unit: 'px', group: 'Adjust' },
  { key: 'tone', label: 'Colour', type: 'select', default: 'colour', group: 'Adjust', options: [['colour', 'Full colour'], ['grey', 'Grayscale'], ['bw', 'Black and white']] },
  { key: 'threshold', label: 'Black and white threshold', type: 'slider', min: 1, max: 254, default: 128, group: 'Adjust', show: ['tone', 'bw'] },
  { key: 'bg', label: 'Background', type: 'select', default: 'keep', group: 'Background', options: [['keep', 'Keep'], ['fill', 'Fill transparent areas'], ['remove', 'Remove background'], ['replace', 'Remove and replace with colour']] },
  { key: 'bgColour', label: 'Background colour', type: 'colour', default: '#ffffff', group: 'Background', show: ['bg', 'fill', 'replace'] },
  { key: 'border', label: 'Border width', type: 'number', min: 0, max: 2000, default: 0, unit: 'px', group: 'Border and text' },
  { key: 'borderColour', label: 'Border colour', type: 'colour', default: '#ffffff', group: 'Border and text' },
  { key: 'text', label: 'Text on image', type: 'text', default: '', group: 'Border and text' },
  { key: 'textPos', label: 'Text position', type: 'select', default: 'bottom', options: position, group: 'Border and text' },
  { key: 'textSize', label: 'Text height', type: 'slider', min: 1, max: 40, default: 6, unit: '% of height', group: 'Border and text' },
  { key: 'textColour', label: 'Text colour', type: 'colour', default: '#ffffff', group: 'Border and text' },
  ...watermark('Watermark'),
  { key: 'metadata', label: 'Photo metadata', type: 'select', default: 'strip', group: 'Metadata and colour', options: [['strip', 'Remove all (recommended)'], ['safe', 'Keep, but remove location and personal details'], ['keep', 'Keep everything, including GPS']] },
  { key: 'profile', label: 'Colour profile', type: 'select', default: 'srgb', group: 'Metadata and colour', options: [['srgb', 'Convert to sRGB (looks right everywhere)'], ['keep', 'Keep original profile']] },
  { ...pages, group: 'PDF input', help: 'Only used when the input is a PDF.' },
];

const videoEdit: Field[] = [
  ...trim,
  { key: 'crop', label: 'Crop', type: 'crop', group: 'Crop and rotate' },
  { key: 'rotate', label: 'Rotate', type: 'select', default: '0', group: 'Crop and rotate', options: [['0', 'None'], ['90', '90° right'], ['180', '180°'], ['270', '90° left']] },
];
const preset: Field[] = [
  { key: 'preset', label: 'Resolution', type: 'select', default: 'original', options: [['original', 'Original'], ['2160', '4K'], ['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['custom', 'Custom']] },
  { key: 'width', label: 'Width', type: 'number', min: 16, max: 7680, unit: 'px', show: ['preset', 'custom'], help: 'Leave one side empty to keep proportions.' },
  { key: 'height', label: 'Height', type: 'number', min: 16, max: 7680, unit: 'px', show: ['preset', 'custom'] },
];
const audioRate: Field[] = [
  { key: 'bitrate', label: 'Bitrate', type: 'select', default: '192', options: ['64', '96', '128', '160', '192', '256', '320'].map((b) => [b, `${b} kbps`]), help: 'Ignored by lossless formats.' },
  { key: 'rate', label: 'Sample rate', type: 'select', default: 'keep', options: [['keep', 'Keep original'], ['22050', '22.05 kHz'], ['44100', '44.1 kHz'], ['48000', '48 kHz'], ['96000', '96 kHz']] },
  { key: 'channels', label: 'Channels', type: 'select', default: 'keep', options: [['keep', 'Keep original'], ['1', 'Mono'], ['2', 'Stereo']] },
];
const AUDIO_FORMATS: Opt[] = opts('mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'aiff', 'wma');
const pdfCompress: Field[] = [
  { key: 'level', label: 'Compression', type: 'select', default: 'medium', options: [['low', 'Low (best quality, 200 DPI)'], ['medium', 'Medium (150 DPI)'], ['high', 'High (smallest, 96 DPI)'], ['custom', 'Custom'], ['lossless', 'Lossless only (no image changes)']] },
  { key: 'q', label: 'Image quality', type: 'slider', min: 5, max: 100, default: 60, show: ['level', 'custom'] },
  { key: 'dpi', label: 'Maximum image resolution', type: 'number', min: 36, max: 600, default: 120, unit: 'DPI', show: ['level', 'custom'] },
  { key: 'grey', label: 'Convert to grayscale', type: 'toggle', default: false },
  { key: 'web', label: 'Optimise for web viewing', type: 'toggle', default: true, help: 'The first page opens before the download finishes.' },
  { key: 'keepOriginal', label: 'Keep the original if it is smaller', type: 'toggle', default: true },
];

export const TOOLS: Tool[] = [
  // ---------- PDF ----------
  { id: 'pdf.merge', name: 'Merge PDFs', cat: 'pdf', icon: 'Combine', desc: 'Join PDFs, images and documents into one PDF, in the order you set.', accept: ['pdf', ...IMAGE, ...OFFICE], mode: 'all', min: 2, needs: ['python'], fields: [{ key: 'name', label: 'File name', type: 'text', default: 'Merged' }] },
  { id: 'pdf.split', name: 'Split PDF', cat: 'pdf', icon: 'Scissors', desc: 'Cut a PDF by ranges, every few pages, or one file per page.', accept: ['pdf'], mode: 'each', needs: ['python'], fields: [
    { key: 'how', label: 'Split', type: 'select', default: 'each', options: [['each', 'One file per page'], ['every', 'Every N pages'], ['ranges', 'By page ranges'], ['extract', 'Extract pages into one file']] },
    { key: 'every', label: 'Pages per file', type: 'number', min: 1, max: 5000, default: 2, show: ['how', 'every'] },
    { key: 'ranges', label: 'Ranges', type: 'text', default: '', placeholder: '1-3, 4-6, 7-', help: 'Each range becomes one file.', show: ['how', 'ranges'] },
    { key: 'pages', label: 'Pages to extract', type: 'text', default: '', placeholder: '1, 3, 5-8', show: ['how', 'extract'] }, pdfPw] },
  { id: 'pdf.compress', name: 'Compress PDF', cat: 'pdf', compress: true, icon: 'FileDown', desc: 'Shrink a PDF. Text stays sharp and selectable.', accept: ['pdf'], mode: 'each', needs: ['python', 'qpdf'], fields: [...pdfCompress, pdfPw] },
  { id: 'pdf.protect', name: 'Protect PDF', cat: 'pdf', icon: 'Lock', desc: 'Encrypt with a password (AES-256) and set permissions.', accept: ['pdf'], mode: 'each', needs: ['qpdf'], fields: [
    { key: 'user', label: 'Password to open', type: 'password', default: '', help: 'Leave empty to only set permissions.' },
    { key: 'owner', label: 'Owner password', type: 'password', default: '', help: 'Needed to change permissions later. Random if empty.' },
    { key: 'print', label: 'Allow printing', type: 'toggle', default: true },
    { key: 'copy', label: 'Allow copying text', type: 'toggle', default: true },
    { key: 'edit', label: 'Allow editing', type: 'toggle', default: true, help: 'Permissions are requests that well-behaved PDF apps honour. They cannot stop screenshots or every kind of copying.' }, pdfPw] },
  { id: 'pdf.unlock', name: 'Unlock PDF', cat: 'pdf', icon: 'LockOpen', desc: 'Remove a password you know from a PDF you may change.', accept: ['pdf'], mode: 'each', needs: ['qpdf'], fields: [{ key: 'password', label: 'Current password', type: 'password', default: '' }] },
  { id: 'pdf.toimages', name: 'PDF to images', cat: 'pdf', icon: 'Images', desc: 'Save each page as JPG or PNG.', accept: ['pdf'], mode: 'each', needs: ['poppler'], fields: [{ key: 'format', label: 'Format', type: 'select', default: 'jpg', options: opts('jpg', 'png', 'webp') }, { key: 'dpi', label: 'Resolution', type: 'number', min: 36, max: 600, default: 150, unit: 'DPI' }, ...quality, pages, pdfPw] },
  { id: 'image.topdf', name: 'Images to PDF', cat: 'pdf', icon: 'FileImage', desc: 'Photos, scans and screenshots into a PDF.', accept: IMAGE, mode: 'all', needs: ['python'], fields: [
    { key: 'name', label: 'File name', type: 'text', default: 'Images' },
    { key: 'join', label: 'Output', type: 'select', default: 'one', options: [['one', 'One PDF'], ['each', 'One PDF per image']] },
    { key: 'size', label: 'Page size', type: 'select', default: 'fit', options: [['fit', 'Match image'], ['a4', 'A4'], ['a3', 'A3'], ['a5', 'A5'], ['letter', 'Letter'], ['legal', 'Legal']] },
    { key: 'orientation', label: 'Orientation', type: 'select', default: 'auto', options: [['auto', 'Automatic'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], show: ['size', 'a4', 'a3', 'a5', 'letter', 'legal'] },
    { key: 'margin', label: 'Margin', type: 'number', min: 0, max: 100, default: 10, unit: 'mm', show: ['size', 'a4', 'a3', 'a5', 'letter', 'legal'] }] },
  { id: 'pdf.stamp', name: 'Page numbers and watermark', cat: 'pdf', icon: 'Stamp', desc: 'Add page numbers, headers, footers and watermarks.', accept: ['pdf'], mode: 'each', needs: ['python'], fields: [
    { key: 'numbers', label: 'Page numbers', type: 'select', default: 'n', options: [['none', 'None'], ['n', '1, 2, 3'], ['of', '1 of 9'], ['page', 'Page 1']] },
    { key: 'numPos', label: 'Number position', type: 'select', default: 'bottom', options: position.filter((p) => p[0] !== 'center') },
    { key: 'first', label: 'Start at', type: 'number', min: 0, max: 100000, default: 1 },
    { key: 'header', label: 'Header', type: 'text', default: '' }, { key: 'footer', label: 'Footer', type: 'text', default: '' },
    { key: 'size', label: 'Text size', type: 'number', min: 4, max: 72, default: 10, unit: 'pt' }, { key: 'colour', label: 'Text colour', type: 'colour', default: '#333333' },
    ...watermark('Watermark').map((f) => (f.key === 'wmPos' ? { ...f, default: 'center' } : f.key === 'wmColour' ? { ...f, default: '#888888' } : f.key === 'wmSize' ? { ...f, default: 60 } : f.key === 'wmOpacity' ? { ...f, default: 25 } : f)),
    { key: 'wmAngle', label: 'Watermark angle', type: 'slider', min: -90, max: 90, default: 45, unit: '°', group: 'Watermark', show: ['wm', 'text', 'image'] }, pages, pdfPw] },
  { id: 'pdf.resize', name: 'Resize pages', cat: 'pdf', icon: 'Scaling', desc: 'Change page size or orientation, scaling the content to fit.', accept: ['pdf'], mode: 'each', needs: ['python'], fields: [
    { key: 'size', label: 'Page size', type: 'select', default: 'a4', options: [['a4', 'A4'], ['a3', 'A3'], ['a5', 'A5'], ['letter', 'Letter'], ['legal', 'Legal']] },
    { key: 'orientation', label: 'Orientation', type: 'select', default: 'auto', options: [['auto', 'Same as page'], ['portrait', 'Portrait'], ['landscape', 'Landscape']] }, pdfPw] },
  { id: 'pdf.validate', name: 'Check digital signatures', cat: 'pdf', icon: 'ShieldCheck', desc: 'Validate certificate signatures and detect changes made after signing.', accept: ['pdf'], mode: 'each', needs: ['pyhanko'], report: true, fields: [] },
  { id: 'pdf.certsign', name: 'Certificate signature', cat: 'pdf', icon: 'BadgeCheck', desc: 'Apply a cryptographic, tamper-evident signature with your certificate.', accept: ['pdf'], mode: 'each', needs: ['pyhanko'], fields: [
    { key: 'cert', label: 'Certificate', type: 'text', default: '', required: true }, { key: 'reason', label: 'Reason', type: 'text', default: '' }, { key: 'location', label: 'Location', type: 'text', default: '' },
    { key: 'visible', label: 'Show a signature box on the last page', type: 'toggle', default: true }] },
  // ---------- Image ----------
  { id: 'image.convert', name: 'Convert and edit images', cat: 'image', icon: 'Image', desc: 'HEIC, JPG, PNG, WEBP, AVIF and more, with resize, crop and adjustments.', accept: [...IMAGE, 'pdf'], mode: 'each', needs: [], fields: imageFields },
  { id: 'image.removebg', name: 'Remove background', cat: 'image', icon: 'Eraser', desc: 'Cut out the subject. Runs on this machine, nothing is uploaded elsewhere.', accept: IMAGE, mode: 'each', needs: ['bgmodel'], fields: [{ key: 'format', label: 'Save as', type: 'select', default: 'png', options: opts('png', 'webp', 'jpg') }, { key: 'fill', label: 'New background', type: 'select', default: 'none', options: [['none', 'Transparent'], ['colour', 'Colour']], help: 'JPG cannot be transparent and uses the colour.' }, { key: 'colour', label: 'Colour', type: 'colour', default: '#ffffff', show: ['fill', 'colour'] }] },
  { id: 'image.compress', name: 'Compress images', cat: 'image', compress: true, icon: 'ImageDown', desc: 'Smaller photos with little visible change.', accept: IMAGE.filter((e) => e !== 'svg' && e !== 'ico'), mode: 'each', needs: [], fields: [
    { key: 'format', label: 'Format', type: 'select', default: 'same', options: [['same', 'Keep format'], ['jpg', 'JPG'], ['webp', 'WEBP'], ['avif', 'AVIF']] },
    { key: 'q', label: 'Quality', type: 'slider', min: 5, max: 100, default: 70 }, { key: 'max', label: 'Limit longest side', type: 'number', min: 16, max: 20000, unit: 'px', help: 'Empty keeps the size.' }] },
  { id: 'image.metadata', name: 'EXIF and metadata remover', cat: 'image', icon: 'MapPinOff', desc: 'Strip GPS or all metadata without re-compressing the picture.', accept: [...IMAGE.filter((e) => !['bmp', 'ico', 'svg'].includes(e)), 'pdf', 'mp4', 'mov', 'm4v'], mode: 'each', needs: ['exiftool'], fields: [{ key: 'what', label: 'Remove', type: 'select', default: 'gps', options: [['gps', 'Location only'], ['personal', 'Location, names, serial numbers'], ['all', 'Everything']] }] },
  // ---------- Video ----------
  { id: 'video.convert', name: 'Convert and edit video', cat: 'video', icon: 'Film', desc: 'Change format, trim, crop, rotate and resize.', accept: [...VIDEO, 'gif'], mode: 'each', needs: ['ffmpeg'], fields: [
    { key: 'format', label: 'Convert to', type: 'select', default: 'mp4', options: opts('mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v') }, ...preset,
    { key: 'fps', label: 'Frame rate', type: 'select', default: 'keep', options: [['keep', 'Keep original'], ...['15', '24', '25', '30', '50', '60'].map((f): Opt => [f, `${f} fps`])] },
    { key: 'control', label: 'Quality', type: 'select', default: 'high', options: [['copy', 'Copy streams (fast, no quality loss)'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low file size'], ['bitrate', 'Set bitrate']], help: 'Copy only works when nothing else changes and the new format supports the codecs.' },
    { key: 'vbitrate', label: 'Video bitrate', type: 'number', min: 100, max: 100000, default: 5000, unit: 'kbps', show: ['control', 'bitrate'] },
    { key: 'mute', label: 'Remove sound', type: 'toggle', default: false }, ...videoEdit] },
  { id: 'video.compress', name: 'Compress video', cat: 'video', compress: true, icon: 'FileVideo', desc: 'Make a smaller MP4.', accept: VIDEO, mode: 'each', needs: ['ffmpeg'], fields: [{ key: 'level', label: 'Compression', type: 'select', default: 'medium', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['target', 'Target size']] }, { key: 'mb', label: 'Target size', type: 'number', min: 1, max: 10000, default: 25, unit: 'MB', show: ['level', 'target'] }, ...preset] },
  { id: 'video.gif', name: 'Video to GIF', cat: 'video', icon: 'Clapperboard', desc: 'Turn a clip into an animated GIF.', accept: VIDEO, mode: 'each', needs: ['ffmpeg'], fields: [{ key: 'width', label: 'Width', type: 'number', min: 16, max: 1920, default: 480, unit: 'px' }, { key: 'fps', label: 'Frames per second', type: 'number', min: 1, max: 50, default: 12 }, ...videoEdit] },
  { id: 'video.audio', name: 'Extract audio', cat: 'video', icon: 'AudioLines', desc: 'Save the sound of a video.', accept: VIDEO, mode: 'each', needs: ['ffmpeg'], fields: [{ key: 'format', label: 'Save as', type: 'select', default: 'mp3', options: AUDIO_FORMATS }, ...audioRate, ...trim] },
  { id: 'video.thumbs', name: 'Video thumbnails', cat: 'video', icon: 'GalleryThumbnails', desc: 'Pull still frames from a video.', accept: VIDEO, mode: 'each', needs: ['ffmpeg'], fields: [{ key: 'how', label: 'Frames', type: 'select', default: 'count', options: [['count', 'Evenly spaced'], ['at', 'At one time']] }, { key: 'count', label: 'How many', type: 'number', min: 1, max: 100, default: 6, show: ['how', 'count'] }, { key: 'at', label: 'Time', type: 'text', default: '0:01', show: ['how', 'at'] }, { key: 'format', label: 'Format', type: 'select', default: 'jpg', options: opts('jpg', 'png') }] },
  // ---------- Audio ----------
  { id: 'audio.convert', name: 'Convert and edit audio', cat: 'audio', icon: 'Music', desc: 'Change format, bitrate, volume and length.', accept: [...AUDIO, ...VIDEO], mode: 'each', needs: ['ffmpeg'], fields: [{ key: 'format', label: 'Convert to', type: 'select', default: 'mp3', options: AUDIO_FORMATS }, ...audioRate, { key: 'volume', label: 'Volume', type: 'slider', min: 0, max: 300, default: 100, unit: '%' }, { key: 'normalise', label: 'Even out loudness', type: 'toggle', default: false }, ...trim] },
  { id: 'audio.merge', name: 'Merge audio', cat: 'audio', icon: 'ListMusic', desc: 'Join recordings end to end.', accept: AUDIO, mode: 'all', min: 2, needs: ['ffmpeg'], fields: [{ key: 'name', label: 'File name', type: 'text', default: 'Merged audio' }, { key: 'format', label: 'Save as', type: 'select', default: 'mp3', options: AUDIO_FORMATS }, ...audioRate] },
  { id: 'audio.compress', name: 'Compress audio', cat: 'audio', compress: true, icon: 'Volume1', desc: 'Smaller MP3 or Opus files.', accept: AUDIO, mode: 'each', needs: ['ffmpeg'], fields: [{ key: 'format', label: 'Format', type: 'select', default: 'mp3', options: opts('mp3', 'opus', 'm4a') }, { key: 'bitrate', label: 'Bitrate', type: 'select', default: '96', options: ['32', '48', '64', '96', '128'].map((b) => [b, `${b} kbps`]) }] },
  // ---------- Documents ----------
  { id: 'doc.convert', name: 'Convert documents', cat: 'document', icon: 'FileText', desc: 'Word, Excel, PowerPoint, OpenDocument, HTML, Markdown and PDF.', accept: Object.keys(DOC_TARGETS), mode: 'each', needs: ['libreoffice'], fields: [{ key: 'format', label: 'Convert to', type: 'select', default: 'pdf', options: opts('pdf', 'docx', 'odt', 'rtf', 'txt', 'html', 'xlsx', 'ods', 'csv', 'pptx', 'odp', 'jpg', 'png') }, { key: 'paper', label: 'Page size', type: 'select', default: 'a4', options: [['a4', 'A4'], ['letter', 'Letter']], help: 'For HTML and Markdown to PDF.' }] },
  { id: 'doc.text', name: 'Extract text', cat: 'document', icon: 'TextSelect', desc: 'Plain text from PDFs and documents.', accept: ['pdf', ...OFFICE], mode: 'each', needs: ['libreoffice', 'poppler'], fields: [{ key: 'layout', label: 'Keep the page layout with spaces', type: 'toggle', default: false }] },
  { id: 'doc.pages', name: 'Page counter', cat: 'document', icon: 'Hash', desc: 'Count pages, words and characters.', accept: ['pdf', ...OFFICE], mode: 'each', needs: ['libreoffice', 'poppler'], report: true, fields: [] },
  // ---------- Archives ----------
  { id: 'archive.create', name: 'Create archive', cat: 'archive', compress: true, icon: 'Archive', desc: 'Pack files into ZIP, 7Z, TAR or TGZ.', accept: 'any', mode: 'all', needs: ['sevenzip'], fields: [{ key: 'name', label: 'Archive name', type: 'text', default: 'Archive' }, { key: 'format', label: 'Format', type: 'select', default: 'zip', options: [['zip', 'ZIP'], ['7z', '7Z'], ['tar', 'TAR'], ['tgz', 'TGZ'], ['gz', 'GZ (one file)']] }, { key: 'level', label: 'Compression', type: 'select', default: '5', options: [['0', 'Store only'], ['1', 'Fast'], ['5', 'Normal'], ['9', 'Smallest']] }, { key: 'password', label: 'Password', type: 'password', default: '', show: ['format', 'zip', '7z'], help: 'AES-256. Older built-in ZIP tools may not open AES-encrypted ZIPs.' }] },
  { id: 'archive.extract', name: 'Extract archives', cat: 'archive', icon: 'PackageOpen', desc: 'Unpack ZIP, 7Z, TAR, GZ and TGZ safely.', accept: ARCHIVE, mode: 'each', needs: ['sevenzip'], fields: [{ key: 'password', label: 'Password', type: 'password', default: '' }] },
  { id: 'archive.list', name: 'Preview archive', cat: 'archive', icon: 'ListTree', desc: 'See what is inside without unpacking.', accept: ARCHIVE, mode: 'each', needs: ['sevenzip'], report: true, fields: [{ key: 'password', label: 'Password', type: 'password', default: '' }] },
  { id: 'archive.add', name: 'Add files to archive', cat: 'archive', icon: 'PackagePlus', desc: 'The first archive in the list receives the other files.', accept: 'any', mode: 'all', min: 2, needs: ['sevenzip'], fields: [{ key: 'password', label: 'Password', type: 'password', default: '' }] },
  { id: 'archive.remove', name: 'Remove files from archive', cat: 'archive', icon: 'PackageMinus', desc: 'Delete entries by name.', accept: ['zip', '7z', 'tar', 'tgz'], mode: 'each', needs: ['sevenzip'], fields: [{ key: 'names', label: 'Entries to remove', type: 'textarea', default: '', required: true, placeholder: 'One path per line, as shown in Preview archive' }, { key: 'password', label: 'Password', type: 'password', default: '' }] },
  // ---------- OCR ----------
  { id: 'ocr.run', name: 'Recognise text (OCR)', cat: 'ocr', icon: 'ScanText', desc: 'Make scans searchable, or pull out their text. You can check and correct the result.', accept: ['pdf', ...IMAGE], mode: 'each', needs: ['tesseract', 'python', 'poppler'], fields: [
    { key: 'format', label: 'Create', type: 'select', default: 'pdf', options: [['pdf', 'Searchable PDF'], ['txt', 'Text file'], ['docx', 'Word document']] },
    { key: 'langs', label: 'Languages', type: 'langs', default: 'eng' }, pages,
    { key: 'dpi', label: 'Scan resolution', type: 'select', default: '300', options: [['200', '200 DPI (faster)'], ['300', '300 DPI'], ['400', '400 DPI (small print)']] }] },
  { id: 'ocr.export', name: 'Export corrected text', cat: 'ocr', icon: 'ScanText', desc: '', internal: true, accept: ['pdf', ...IMAGE], mode: 'each', needs: ['python'], fields: [{ key: 'format', label: 'Create', type: 'select', default: 'pdf', options: [['pdf', 'PDF'], ['txt', 'TXT'], ['docx', 'DOCX']] }, { key: 'data', label: 'Data', type: 'json', required: true }] },
  // ---------- Utilities ----------
  { id: 'util.metadata', name: 'Metadata viewer', cat: 'utility', icon: 'Info', desc: 'Everything a file says about itself, including EXIF and true type.', accept: 'any', mode: 'each', needs: ['exiftool'], report: true, fields: [] },
  { id: 'util.hash', name: 'File hashes', cat: 'utility', icon: 'Fingerprint', desc: 'MD5, SHA-1, SHA-256 and SHA-512 checksums.', accept: 'any', mode: 'each', needs: [], report: true, fields: [] },
  { id: 'util.duplicates', name: 'Find duplicates', cat: 'utility', icon: 'CopyCheck', desc: 'Compare the files you add by content, not by name.', accept: 'any', mode: 'all', min: 2, needs: [], report: true, fields: [] },
  { id: 'util.compare', name: 'Compare two files', cat: 'utility', icon: 'GitCompare', desc: 'Text differences line by line, or the first different byte.', accept: 'any', mode: 'all', min: 2, max: 2, needs: [], report: true, fields: [] },
  { id: 'util.sizes', name: 'Size analyser', cat: 'utility', icon: 'ChartPie', desc: 'What takes up the space, by type and by file.', accept: 'any', mode: 'all', needs: [], report: true, fields: [] },
  { id: 'util.rename', name: 'Batch rename', cat: 'utility', icon: 'PencilLine', desc: 'Makes renamed copies using a pattern.', accept: 'any', mode: 'all', needs: [], fields: [
    { key: 'pattern', label: 'New name', type: 'text', default: '{name}-{n}', help: '{name} original name, {n} number, {date} today. The extension is kept.', required: true }, { key: 'find', label: 'Find', type: 'text', default: '' }, { key: 'replace', label: 'Replace with', type: 'text', default: '' },
    { key: 'start', label: 'Start number', type: 'number', min: 0, max: 1000000, default: 1 }, { key: 'pad', label: 'Digits', type: 'number', min: 1, max: 8, default: 2 }, { key: 'case', label: 'Letter case', type: 'select', default: 'keep', options: [['keep', 'Keep'], ['lower', 'lower case'], ['upper', 'UPPER CASE']] }] },
  { id: 'util.barcode', name: 'QR and barcode maker', cat: 'utility', icon: 'QrCode', desc: 'QR codes, Code 128, EAN, UPC, Data Matrix and more.', accept: [], mode: 'none', needs: [], fields: [
    { key: 'type', label: 'Type', type: 'select', default: 'qrcode', options: [['qrcode', 'QR code'], ['code128', 'Code 128'], ['ean13', 'EAN-13'], ['ean8', 'EAN-8'], ['upca', 'UPC-A'], ['code39', 'Code 39'], ['itf14', 'ITF-14'], ['datamatrix', 'Data Matrix'], ['pdf417', 'PDF417'], ['azteccode', 'Aztec']] },
    { key: 'text', label: 'Text or link', type: 'textarea', default: '', required: true }, { key: 'format', label: 'Save as', type: 'select', default: 'png', options: opts('png', 'svg') }, { key: 'scale', label: 'Size', type: 'slider', min: 1, max: 20, default: 8 },
    { key: 'colour', label: 'Colour', type: 'colour', default: '#000000' }, { key: 'label', label: 'Print the text under barcodes', type: 'toggle', default: true }] },
  // ---------- Used by the app itself ----------
  { id: 'pdf.edit', name: 'Edit PDF', cat: 'pdf', icon: 'FilePen', desc: '', internal: true, accept: ['pdf'], mode: 'all', needs: ['python'], fields: [{ key: 'name', label: 'Name', type: 'text', default: '' }, { key: 'spec', label: 'Edits', type: 'json', required: true }, pdfPw] },
  { id: 'pdf.inspect', name: 'Inspect PDF', cat: 'pdf', icon: 'FilePen', desc: '', internal: true, report: true, accept: ['pdf'], mode: 'each', needs: ['python'], fields: [{ key: 'page', label: 'Page', type: 'number', min: 0, max: 100000 }, pdfPw] },
  { id: 'image.preview', name: 'Preview image', cat: 'image', icon: 'Image', desc: '', internal: true, report: true, accept: [...IMAGE, 'pdf'], mode: 'each', needs: [], fields: imageFields },
  { id: 'file.preview', name: 'Make preview', cat: 'utility', icon: 'Eye', desc: '', internal: true, report: true, accept: 'any', mode: 'each', needs: [], fields: [{ key: 'kind', label: 'Kind', type: 'select', default: 'thumb', options: [['thumb', 'Thumb'], ['view', 'View']] }] },
  { id: 'sign.finalise', name: 'Finish signing', cat: 'pdf', icon: 'FilePen', desc: '', internal: true, accept: ['pdf'], mode: 'each', needs: ['python'], fields: [{ key: 'envelope', label: 'Envelope', type: 'text', required: true }] },
];

export const TOOL = Object.fromEntries(TOOLS.map((t) => [t.id, t])) as Record<string, Tool>;
export const visibleTools = TOOLS.filter((t) => !t.internal);
export type Options = Record<string, any>;

export const defaults = (t: Tool): Options => Object.fromEntries(t.fields.filter((f) => f.default !== undefined).map((f) => [f.key, f.default]));
export const isShown = (f: Field, o: Options) => !f.show || f.show.slice(1).includes(o[f.show[0]]);

export function accepts(t: Tool, ext: string) {
  return t.accept === 'any' || t.accept.includes(ext);
}

/** Validates untrusted options against the registry. Throws a message fit for the user. */
export function parseOptions(t: Tool, raw: unknown): Options {
  const inp = (raw && typeof raw === 'object' ? raw : {}) as Options;
  const out = defaults(t);
  for (const f of t.fields) {
    const v = inp[f.key];
    if (v === undefined || v === null || v === '') continue;
    const bad = (why: string): never => {
      throw new Error(`${f.label}: ${why}`);
    };
    switch (f.type) {
      case 'number':
      case 'slider': {
        const n = Number(v);
        if (!Number.isFinite(n)) bad('must be a number.');
        if (n < (f.min ?? -Infinity) || n > (f.max ?? Infinity)) bad(`must be between ${f.min} and ${f.max}.`);
        out[f.key] = n;
        break;
      }
      case 'toggle':
        out[f.key] = v === true || v === 'true';
        break;
      case 'select':
        if (!f.options!.some((o) => o[0] === String(v))) bad('is not one of the choices.');
        out[f.key] = String(v);
        break;
      case 'colour':
        if (!/^#[0-9a-f]{6}$/i.test(v)) bad('must be a colour like #336699.');
        out[f.key] = v;
        break;
      case 'crop': {
        const c = ['x', 'y', 'w', 'h'].map((k) => Number(v[k]));
        if (c.some((n) => !Number.isFinite(n) || n < 0 || n > 1) || c[2] < 0.005 || c[3] < 0.005) bad('is not a valid area.');
        out[f.key] = { x: c[0], y: c[1], w: Math.min(c[2], 1 - c[0]), h: Math.min(c[3], 1 - c[1]) };
        break;
      }
      case 'file':
        if (!/^[a-f0-9]{24}$/.test(v)) bad('is not a file.');
        out[f.key] = v;
        break;
      case 'langs':
        if (!/^[a-zA-Z_]{3,20}(\+[a-zA-Z_]{3,20}){0,5}$/.test(v)) bad('is not a list of languages.');
        out[f.key] = v;
        break;
      case 'json':
        if (typeof v !== 'object') bad('is missing.');
        out[f.key] = v;
        break;
      default: {
        const s = String(v);
        if (s.length > 20_000) bad('is too long.');
        if (/\u0000/.test(s)) bad('contains invalid characters.');
        if (f.type === 'password' && /[\r\n]/.test(s)) bad('cannot contain line breaks.');
        out[f.key] = s;
      }
    }
  }
  for (const f of t.fields) if (f.required && isShown(f, out) && (out[f.key] === undefined || out[f.key] === '')) throw new Error(`${f.label} is required.`);
  return out;
}

/** "1-3, 5, 8-" to zero-based indexes, in the order written. */
export function parsePages(s: string | undefined, count: number): number[] {
  if (!s?.trim()) return Array.from({ length: count }, (_, i) => i);
  return s.split(',').flatMap((part) => {
    const m = part.trim().match(/^(\d+)?\s*(-)?\s*(\d+)?$/);
    if (!m || (!m[1] && !m[3])) throw new Error(`"${part.trim()}" is not a page range. Use something like 1-3, 5.`);
    const a = m[1] ? +m[1] : 1;
    const b = m[2] ? (m[3] ? +m[3] : count) : a;
    if (a < 1 || b > count || a > b) throw new Error(`Page range "${part.trim()}" is outside this document (${count} ${count === 1 ? 'page' : 'pages'}).`);
    return Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i);
  });
}

export const kindMime = (ext: string) => TYPES[ext]?.mime ?? 'application/octet-stream';
