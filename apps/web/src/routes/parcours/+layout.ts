import { requireMember } from '../../lib/member-guard.js';

export const load = ({ url }) => requireMember(url);
