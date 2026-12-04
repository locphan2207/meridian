/**
 * The one `ApprovalBox` this process holds (`domain/xCallback.ts`): what X's
 * redirect carried, kept in memory for the Approve X workflow's runner to
 * take. Production is one VM and one process, so the redirect and the poll
 * meet here. Nothing is written anywhere and no code is ever logged.
 */

import { ApprovalBox } from '$lib/domain/xCallback';

export const approvals = new ApprovalBox();
