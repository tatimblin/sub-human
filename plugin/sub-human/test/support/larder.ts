// A room plan waiting on cal (#37): the pending review the pane and card tests draw.
import type { Pending } from '../../module/plans-pending.js';

/** dev asks me (cal) about larder v4, which ada wrote and eli asked changes on; ivy owns a part but wasn't asked. */
export const LARDER: Pending = {
  kind: 'review', key: 'review:larder:4', name: 'larder', version: 4, from: 'dev', hash: 'h4', files: [],
  credit: { wrote: ['ada', 'dev'], changes: ['eli'], asked: ['cal', 'eli'] }, members: ['ada', 'cal', 'dev', 'eli', 'ivy'],
};
export const LARDER_TEXT = '# Larder (v3)\n## The store (owner: dev)\n- @ivy the docs\n- @cal the API\n- the tests';
