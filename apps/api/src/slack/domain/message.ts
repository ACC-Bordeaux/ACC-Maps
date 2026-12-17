import { slackTemplateVariables, type GroupRideDay, type RouteSummary } from '@accmaps/shared';

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

/** Variables of the day's template that `template` does not contain. */
export const missingVariables = (template: string, day: GroupRideDay) =>
  slackTemplateVariables(day).filter((v) => !template.includes(v));

/** The fields of a route the message shows. */
export type MessageRoute = Pick<RouteSummary, 'name' | 'distanceM' | 'elevationGainM'>;

export interface MessageContext {
  /** `YYYY-MM-DD` */
  date: string;
  short?: MessageRoute;
  long?: MessageRoute;
  /** The single ride of a Monday or Saturday */
  single?: MessageRoute;
  link: string;
}

/** Slack's mrkdwn reserves these three characters: they must be escaped in inserted text. */
const escapeSlack = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const km = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const metres = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

/** `Name · 45,3 km · 241 m D+` (the elevation is left out when the GPX file has none). */
export function formatRoute(r: MessageRoute): string {
  const parts = [r.name, `${km.format(r.distanceM / 1000)} km`];
  if (r.elevationGainM !== null) parts.push(`${metres.format(r.elevationGainM)} m D+`);
  return escapeSlack(parts.join(' · '));
}

/**
 * Fills the template. A line that uses a route variable is left out when that route is missing (a
 * group ride may have only one of its two routes), so the message never shows an empty "Longue :".
 */
export function renderMessage(template: string, ctx: MessageContext): string {
  const [y = 0, m = 1, d = 1] = ctx.date.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
  const date = `${d === 1 ? '1er' : d} ${MONTHS[m - 1] ?? ''}`;
  return template
    .split('\n')
    .filter(
      (line) =>
        !(line.includes('{parcours_court}') && !ctx.short) &&
        !(line.includes('{parcours_long}') && !ctx.long) &&
        !(line.includes('{parcours}') && !ctx.single),
    )
    .map((line) =>
      line
        .split('{jour}')
        .join(weekday)
        .split('{date}')
        .join(date)
        .split('{parcours_court}')
        .join(ctx.short ? formatRoute(ctx.short) : '')
        .split('{parcours_long}')
        .join(ctx.long ? formatRoute(ctx.long) : '')
        .split('{parcours}')
        .join(ctx.single ? formatRoute(ctx.single) : '')
        .split('{lien}')
        .join(ctx.link),
    )
    .join('\n');
}
