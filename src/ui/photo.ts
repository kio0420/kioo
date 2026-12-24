import { h } from './dom';
import { t } from './i18n';

/** Commons serves any file through Special:FilePath, scaled to the width asked for. */
const COMMONS = 'https://commons.wikimedia.org/wiki/';

const fileName = (file: string): string => encodeURIComponent(file.replace(/ /g, '_'));

/** Address of a scaled copy of the file. */
export const photoUrl = (file: string, width = 96): string =>
  `${COMMONS}Special:FilePath/${fileName(file)}?width=${width}`;

/** The file's own Commons page, which names its author and licence. */
export const photoPage = (file: string): string => `${COMMONS}File:${fileName(file)}`;

/** Wait before the one retry, in milliseconds. */
export const PHOTO_RETRY_MS = 2000;

/**
 * A small portrait that links to its Commons page for the credit.
 * Wikimedia sometimes refuses a thumbnail once and serves it a moment later,
 * so a failed picture is tried once more; if that fails too, the link is
 * removed so no broken image shows.
 */
export function figurePhoto(file: string, name: string): HTMLElement {
  const link = h('a', {
    class: 'match-photo',
    href: photoPage(file),
    target: '_blank',
    rel: 'noopener noreferrer',
    title: t('figPhotoCredit', { name }),
  });
  const src = photoUrl(file, 96);
  let retried = false;
  const img = h('img', {
    src,
    alt: t('figPhotoAlt', { name }),
    width: 48,
    height: 48,
    loading: 'lazy',
    decoding: 'async',
    referrerpolicy: 'no-referrer',
    onerror: () => {
      if (retried) { link.remove(); return; }
      retried = true;
      setTimeout(() => { img.removeAttribute('src'); img.setAttribute('src', src); }, PHOTO_RETRY_MS);
    },
  });
  link.append(img);
  return link;
}
