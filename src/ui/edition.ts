/** Question-bank edition: 'std' = the original bank, 'tw' = the Taiwan-calibrated one (URL `ed=tw`). */
export type Edition = 'std' | 'tw';

export const edFromSearch = (search: string): Edition =>
  new URLSearchParams(search).get('ed') === 'tw' ? 'tw' : 'std';

/** Query-string suffix for an edition ('' for the original, so old URLs stay unchanged). */
export const edQuery = (ed: Edition): string => (ed === 'tw' ? '&ed=tw' : '');
